import { useState } from "react";
import { cloudSave, listPlayers, setMyName, visited, visitId, type PlayerEntry } from "../proto/cloudSave";
import "./visit.css";

// Multijoueur, première étape : voir les îles des autres joueurs (lecture seule, pas encore d'attaque).
// Sur son île : bouton « Îles voisines » (liste + choix de son nom). En visite : bandeau + retour.

const islandName = (name: string | null | undefined) => name || "Île sans nom";
const goHome = () => location.assign(location.pathname);

export function VisitPanel() {
  const [open, setOpen] = useState(false);
  const [players, setPlayers] = useState<PlayerEntry[]>();
  const [error, setError] = useState("");
  const [name, setName] = useState(cloudSave.name);

  if (visitId) {
    return (
      <div className="vz-banner">
        <span>Île de <b>{islandName(visited?.name)}</b> · niveau {visited?.level ?? 1} · visite</span>
        <button onClick={goHome}>Retour à mon île</button>
      </div>
    );
  }

  async function toggle() {
    if (open) { setOpen(false); return; }
    setOpen(true);
    setError("");
    setName(cloudSave.name);
    try { setPlayers(await listPlayers()); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }
  async function saveName() {
    setError("");
    try { await setMyName(name); setPlayers(await listPlayers()); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }

  return (
    <>
      <button className="vz-open" onClick={() => void toggle()}>Îles voisines</button>
      {open && (
        <div className="vz-panel">
          <div className="vz-head"><b>Îles voisines</b><button onClick={() => setOpen(false)}>✕</button></div>
          <label className="vz-name">
            Nom de mon île
            <span>
              <input value={name} maxLength={24} placeholder="Ex. Nils" onChange={e => setName(e.target.value)}
                onKeyDown={e => { e.stopPropagation(); if (e.key === "Enter") void saveName(); }} />
              <button onClick={() => void saveName()}>OK</button>
            </span>
          </label>
          {error && <p className="vz-error">{error}</p>}
          <ul>
            {players?.map(p => (
              <li key={p.id}>
                <span>{islandName(p.name)}{p.me ? " (moi)" : ""} · niv. {p.level}</span>
                {!p.me && <button onClick={() => location.assign("?visite=" + encodeURIComponent(p.id))}>Visiter</button>}
              </li>
            ))}
            {players?.length === 0 && <li>Aucune île pour l’instant.</li>}
          </ul>
        </div>
      )}
    </>
  );
}
