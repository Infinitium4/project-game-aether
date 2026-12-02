// Menu de la caserne : former les trois troupes de Sylvaris, voir la file d'entraînement et l'armée.
// Composant d'affichage seul (même habillage que la boutique) : le jeu lui donne les données.
import { Icon } from "./icons";
import "./troops.css";

export interface TroopCard {
  id: string;
  label: string;
  icon: string;
  role: string;
  seconds: number;
  costs: { icon: string; amount: number; missing: boolean }[];
  /** Soldats de ce type déjà formés. */
  count: number;
  /** Raison de ne pas pouvoir former, ou undefined. */
  locked?: string;
}

export interface TroopsPanelProps {
  cards: TroopCard[];
  queue: { id: string; label: string; icon: string; left: number; total: number; active: boolean }[];
  total: number;
  cap: number;
  barracks: number;
  crewed: number;
  cannons: number;
  squads: number;
  onTrain: (id: string) => void;
  onCancel: (id: string) => void;
  onClose: () => void;
}

const fmt = (n: number) => Math.floor(n).toLocaleString("fr-FR").replace(/\s/g, " ");

export function TroopsPanel(p: TroopsPanelProps) {
  const pct = Math.min(100, 100 * p.total / Math.max(1, p.cap));
  return (
    <>
      <div className="ah-backdrop" onClick={p.onClose} />
      <section className="ah-shop-panel ah-troops" aria-label="Caserne">
        <header>
          <h2 className="ah-outline">Caserne · Entraînement</h2>
          <button className="ah-close" aria-label="Fermer" onClick={p.onClose}><Icon name="close" /></button>
        </header>
        <div className="ah-army">
          <span className="ah-army-cap" title={`${p.total} troupes sur ${p.cap} places (${p.barracks} caserne${p.barracks > 1 ? "s" : ""})`}>
            <b className="ah-outline">Armée {p.total}/{p.cap}</b>
            <i><em style={{ width: `${pct}%` }} /></i>
          </span>
          <span className="ah-army-info">
            Défenses servies : <b>{p.crewed}/{p.cannons}</b> · Escouades en patrouille : <b>{p.squads}</b>
          </span>
        </div>
        <div className="ah-cards">
          {p.cards.map(c => (
            <button key={c.id} className={`ah-card ah-card-troupe-${c.id}`} aria-disabled={!!c.locked} title={c.locked ?? `Former : ${c.label}`}
              onClick={() => { if (!c.locked) p.onTrain(c.id); }}>
              <span className="ah-card-art"><img src={c.icon} alt="" /><b className="ah-troop-count ah-outline">×{c.count}</b></span>
              <strong className="ah-outline">{c.label}</strong>
              <small>{c.role}</small>
              <span className="ah-costs">
                {c.costs.map(k => (
                  <span key={k.icon} className={k.missing ? "ah-missing" : ""}><img src={k.icon} alt="" />{fmt(k.amount)}</span>
                ))}
                <span className="ah-time"><Icon name="calendar" />{c.seconds} s</span>
              </span>
              {c.locked && <em className="ah-lock">{c.locked}</em>}
            </button>
          ))}
        </div>
        <div className="ah-queue" aria-label="File d'entraînement">
          {p.queue.length === 0 ? (
            <p>Aucune troupe à l'entraînement. Clique sur une carte pour en former une.</p>
          ) : p.queue.map((q, i) => (
            <span key={i} className={`ah-queue-item${q.active ? " ah-active" : ""}`} title={q.active ? `${q.label} : encore ${Math.ceil(q.left)} s` : `${q.label} : en attente`}>
              <img src={q.icon} alt={q.label} />
              <i><em style={{ width: `${100 * (1 - q.left / q.total)}%` }} /></i>
              <small>{q.active ? `${Math.ceil(q.left)} s` : "attente"}</small>
              {i === p.queue.length - 1 || p.queue[i + 1].id !== q.id ? (
                <button className="ah-queue-x" aria-label={`Annuler ${q.label}`} title="Annuler (remboursé)" onClick={() => p.onCancel(q.id)}><Icon name="close" /></button>
              ) : null}
            </span>
          ))}
        </div>
      </section>
    </>
  );
}
