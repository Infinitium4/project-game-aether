import { buildingTypes, type ConstructionSlot } from "../construction";
import { Button, Icon, Panel, Resource, Tooltip, type IconName } from "./primitives";

const costs: Record<string, number> = {
  "maison": 80, "ferme": 120, "mine-de-cristal": 180, "hotel-de-ville": 240,
};

export function Hud({ onMenu, inspecting }: { onMenu: () => void; inspecting: boolean }) {
  return <header className="hud">
    <Panel className="realm">
      <span className="realm__mark" aria-hidden="true">✦</span>
      <div><h1>Project Aether</h1><p>{inspecting ? "Inspection GLB" : "Sylvaris · Couronne des Vents"}</p></div>
    </Panel>
    <dl className="panel resources" aria-label="Ressources de l’île">
      <Resource icon="cristaux" label="Cristaux" value={320} />
      <Resource icon="bois" label="Bois" value={540} />
      <Resource icon="pierre" label="Pierre" value={260} />
      <Resource icon="villageois" label="Villageois" value={10} />
    </dl>
    <Button onClick={onMenu} aria-haspopup="dialog"><span aria-hidden="true">☰</span> Menu</Button>
  </header>;
}

interface BuildTrayProps {
  slots: readonly ConstructionSlot[];
  selected: string | null;
  onSelect: (id: string) => void;
  onCancel: () => void;
  onSlot: (slot: ConstructionSlot) => void;
  inspecting: boolean;
}

export function BuildTray({ slots, selected, onSelect, onCancel, onSlot, inspecting }: BuildTrayProps) {
  const building = buildingTypes.find(item => item.id === selected);
  const occupied = slots.filter(slot => slot.buildingId).length;
  return <section className="build-tray" aria-labelledby="construction-heading">
    <Panel className="build-panel">
      <div className="build-heading">
        <h2 id="construction-heading">Construction</h2>
        <p>{inspecting ? "Reviens à ton île pour construire." : slots.length === 0 ?
          "La construction sera disponible avec l’île du joueur." : building ?
          "Choisis un emplacement libre." : `${occupied} / ${slots.length} emplacements occupés`}</p>
        {building && <Button className="ui-button--quiet" onClick={onCancel}>Annuler <kbd>Échap</kbd></Button>}
      </div>
      <div className="build-cards">
        {buildingTypes.map(item => {
          const fits = slots.some(slot => slot.radius >= item.slotRadius);
          const available = slots.some(slot => slot.phase === "free" && slot.radius >= item.slotRadius);
          const reason = !slots.length ? "Aucun emplacement disponible." : !fits ?
            "Les emplacements de cette île sont trop petits." : !available ?
            "Les emplacements de cette taille sont occupés." : "";
          return <Tooltip key={item.id} text={reason || `Rayon minimal de ${item.slotRadius} mètres.`}>
            {id => <button type="button" className="build-card" aria-describedby={id} aria-disabled={!available}
              aria-pressed={selected === item.id} onClick={() => onSelect(item.id)}>
              <Icon name={item.id as IconName} />
              <span className="build-card__text">
                <strong>{item.label}</strong>
                <span className="build-card__details">
                  <span><span aria-hidden="true" className="crystal-mark">◆</span> {costs[item.id]} cristaux</span>
                  <span>Rayon {item.slotRadius} m</span>
                </span>
              </span>
            </button>}
          </Tooltip>;
        })}
      </div>
      {slots.length > 0 && <div className="slot-list" aria-label="Emplacements de construction">
        {slots.map(slot => {
          const state = slot.phase === "complete" ? "occupé" : slot.phase === "building" ? "chantier" :
            slot.phase === "loading" ? "chargement" : building && slot.radius < building.slotRadius ? "trop petit" : "libre";
          return <Button key={slot.id} className={`slot slot--${state === "libre" ? "free" : "restricted"}`}
            aria-label={`Emplacement ${slot.id.slice(6)}, ${state}`} onClick={() => onSlot(slot)}>
            <span>{slot.id.slice(6)}</span> {state}
          </Button>;
        })}
      </div>}
    </Panel>
  </section>;
}
