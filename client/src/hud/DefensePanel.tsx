// Panneau d'un canon sélectionné : niveau, réglages actuels et suivants, bouton Améliorer.
// Composant d'affichage seul (même habillage que la boutique et la caserne) : le jeu lui donne les données.
import { Icon } from "./icons";
import "./defense.css";

export interface DefenseStat { label: string; now: string; next?: string }

export interface DefensePanelProps {
  /** Nom du bâtiment (par défaut : Canon de défense). */
  title?: string;
  icon: string;
  level: number;
  max: number;
  name: string;
  nextName?: string;
  stats: DefenseStat[];
  costs: { icon: string; amount: number; missing: boolean }[];
  seconds?: number;
  /** Amélioration en cours : secondes restantes et totales. */
  upgrading?: { to: number; left: number; total: number };
  /** Raison de ne pas pouvoir améliorer, ou undefined. */
  locked?: string;
  onUpgrade: () => void;
  /** Essai (mode développement) : voir directement un niveau, sans payer. */
  onPreview?: (level: number) => void;
  onClose: () => void;
}

const fmt = (n: number) => Math.floor(n).toLocaleString("fr-FR").replace(/\s/g, " ");
const time = (s: number) => s >= 60 ? `${Math.floor(s / 60)} min ${Math.round(s % 60).toString().padStart(2, "0")}` : `${Math.ceil(s)} s`;

export function DefensePanel(p: DefensePanelProps) {
  const up = p.upgrading;
  return (
    <>
      <div className="ah-backdrop" onClick={p.onClose} />
      <section className="ah-shop-panel ah-defense" aria-label={p.title ?? "Canon de défense"}>
        <header>
          <h2 className="ah-outline">{p.title ?? "Canon de défense"} · Niveau {p.level}</h2>
          <button className="ah-close" aria-label="Fermer" onClick={p.onClose}><Icon name="close" /></button>
        </header>
        <div className="ah-defense-body">
          <span className="ah-defense-art">
            <img src={p.icon} alt="" />
            <b className="ah-defense-lvl ah-outline">{p.level}</b>
          </span>
          <div className="ah-defense-info">
            <strong className="ah-outline">{p.name}</strong>
            <span className="ah-defense-pips" aria-label={`Niveau ${p.level} sur ${p.max}`}>
              {Array.from({ length: p.max }, (_, i) => <i key={i} className={i < p.level ? "on" : ""} />)}
            </span>
            <table className="ah-defense-stats">
              <tbody>
                {p.stats.map(s => (
                  <tr key={s.label}>
                    <th>{s.label}</th>
                    <td>{s.now}</td>
                    {s.next !== undefined && <td className="ah-defense-next">→ {s.next}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        {up ? (
          <div className="ah-defense-work">
            <span>Amélioration vers le niveau {up.to} : encore <b>{time(up.left)}</b></span>
            <i><em style={{ width: `${100 * (1 - up.left / Math.max(1, up.total))}%` }} /></i>
          </div>
        ) : p.nextName ? (
          <button className="ah-defense-upgrade" aria-disabled={!!p.locked} title={p.locked ?? `Améliorer : ${p.nextName}`}
            onClick={() => { if (!p.locked) p.onUpgrade(); }}>
            <strong className="ah-outline">Améliorer → niveau {p.level + 1}</strong>
            <small>{p.nextName}</small>
            <span className="ah-costs">
              {p.costs.map(k => (
                <span key={k.icon} className={k.missing ? "ah-missing" : ""}><img src={k.icon} alt="" />{fmt(k.amount)}</span>
              ))}
              {p.seconds !== undefined && <span className="ah-time"><Icon name="calendar" />{time(p.seconds)}</span>}
            </span>
            {p.locked && <em className="ah-lock">{p.locked}</em>}
          </button>
        ) : (
          <p className="ah-defense-max ah-outline">Niveau maximum !</p>
        )}
        {p.onPreview && (
          <div className="ah-defense-test" aria-label="Essai des niveaux">
            <span>Essai (gratuit, non sauvegardé) :</span>
            {Array.from({ length: p.max }, (_, i) => (
              <button key={i} className={i + 1 === p.level ? "on" : ""} onClick={() => p.onPreview!(i + 1)}>{i + 1}</button>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
