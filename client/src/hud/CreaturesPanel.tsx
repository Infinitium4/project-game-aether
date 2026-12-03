// Menu de la Dragonnerie : faire éclore un œuf de créature et suivre l'élevage (œuf, bébé, adulte).
// Composant d'affichage seul (même habillage que la caserne) : le jeu lui donne les données.
import { Icon } from "./icons";
import "./troops.css";
import "./creatures.css";

export interface CreatureCardView {
  id: string;
  label: string;
  icon: string;
  role: string;
  /** Durées d'incubation et de croissance (s). */
  hatch: number;
  grow: number;
  costs: { icon: string; amount: number; missing: boolean }[];
  count: number;
  locked?: string;
}

export interface CreaturesPanelProps {
  cards: CreatureCardView[];
  /** Créatures élevées : étape, temps restant, ce que fait l'adulte. */
  brood: { uid: number; label: string; icon: string; stage: "oeuf" | "bebe" | "adulte"; left: number; total: number; doing: string }[];
  cap: number;
  nests: number;
  onHatch: (id: string) => void;
  onClose: () => void;
  /** Nom selon la Voie : Fosse de dressage (Sceau), Sanctuaire des dragons (Pacte). */
  title?: string;
}

const fmt = (n: number) => Math.floor(n).toLocaleString("fr-FR").replace(/\s/g, " ");
const STAGE = { oeuf: "Œuf", bebe: "Bébé", adulte: "Adulte" };

export function CreaturesPanel(p: CreaturesPanelProps) {
  const pct = Math.min(100, 100 * p.brood.length / Math.max(1, p.cap));
  return (
    <>
      <div className="ah-backdrop" onClick={p.onClose} />
      <section className="ah-shop-panel ah-troops ah-creatures" aria-label="Dragonnerie">
        <header>
          <h2 className="ah-outline">{p.title ?? "Dragonnerie"} · Élevage</h2>
          <button className="ah-close" aria-label="Fermer" onClick={p.onClose}><Icon name="close" /></button>
        </header>
        <div className="ah-army">
          <span className="ah-army-cap" title={`${p.brood.length} créatures sur ${p.cap} places (${p.nests} Dragonnerie${p.nests > 1 ? "s" : ""})`}>
            <b className="ah-outline">Créatures {p.brood.length}/{p.cap}</b>
            <i><em style={{ width: `${pct}%` }} /></i>
          </span>
          <span className="ah-army-info">Une place par perchoir · les adultes défendent l'île pendant les raids</span>
        </div>
        <div className="ah-cards">
          {p.cards.map(c => (
            <button key={c.id} className={`ah-card ah-card-creature-${c.id}`} aria-disabled={!!c.locked} title={c.locked ?? `Faire éclore : ${c.label}`}
              onClick={() => { if (!c.locked) p.onHatch(c.id); }}>
              <span className="ah-card-art"><img src={c.icon} alt="" /><b className="ah-troop-count ah-outline">×{c.count}</b></span>
              <strong className="ah-outline">{c.label}</strong>
              <small>{c.role}</small>
              <span className="ah-costs">
                {c.costs.map(k => (
                  <span key={k.icon} className={k.missing ? "ah-missing" : ""}><img src={k.icon} alt="" />{fmt(k.amount)}</span>
                ))}
                <span className="ah-time" title="Incubation de l'œuf, puis croissance du bébé"><Icon name="calendar" />{c.hatch} s + {c.grow} s</span>
              </span>
              {c.locked && <em className="ah-lock">{c.locked}</em>}
            </button>
          ))}
        </div>
        <div className="ah-queue ah-brood" aria-label="Créatures élevées">
          {p.brood.length === 0 ? (
            <p>Aucune créature pour l'instant. Clique sur une carte pour poser un œuf dans le nid.</p>
          ) : p.brood.map(b => (
            <span key={b.uid} className={`ah-queue-item ah-active ah-stage-${b.stage}`} title={`${b.label} : ${b.doing}`}>
              <img src={b.icon} alt={b.label} />
              <b className="ah-stage">{STAGE[b.stage]}</b>
              {b.stage !== "adulte" ? (
                <>
                  <i><em style={{ width: `${100 * (1 - b.left / Math.max(1, b.total))}%` }} /></i>
                  <small>{Math.ceil(b.left)} s</small>
                </>
              ) : <small>{b.doing}</small>}
            </span>
          ))}
        </div>
      </section>
    </>
  );
}
