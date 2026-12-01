// Voies d'AEDROMA dans le HUD : jauges du Penchant (ou insigne de la Voie jurée), cartes
// d'événements à choix, conséquence de la décision, bouton et scène du Serment.
// Composant d'affichage : l'état vient de proto/voies.ts, les ressources passent par le HUD.
import { useEffect, useState, useSyncExternalStore } from "react";
import { EVENTS, FAVORS, voies, VOIES, VOIE_INFO, type EventChoice, type Voie } from "../proto/voies";
import "./voies.css";

type Gain = Partial<Record<"cristaux" | "bois" | "pierre", number>>;

const svg = (body: string) => `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${body}</svg>`)}`;
const INK = "#1a0f1a";

/** Icônes des ressources de Voie (dessinées ici, aucune ressource externe). */
export const VOIE_ICONS = {
  // Éther raffiné : cristal taillé pourpre, cerclé de laiton.
  ether: svg(`<circle cx="32" cy="34" r="25" fill="#3a1830" stroke="${INK}" stroke-width="3"/><circle cx="32" cy="34" r="21" fill="none" stroke="#c99a4a" stroke-width="3"/>
    <path d="M32 12 46 28 32 54 18 28Z" fill="#d23a7a" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>
    <path d="M32 12 38 28 32 54 26 28Z" fill="#ff7ab0"/><path d="M18 28h28" stroke="${INK}" stroke-width="2"/><path d="M27 18l4-4" stroke="#fff" stroke-width="2.5" stroke-linecap="round"/>`),
  // Sève d'Aube : goutte d'or et de jade, deux feuilles.
  seve: svg(`<path d="M14 40c-6-8 2-18 12-16-2 8-6 13-12 16Z" fill="#3cae64" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>
    <path d="M50 40c6-8-2-18-12-16 2 8 6 13 12 16Z" fill="#3cae64" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>
    <path d="M32 8C26 20 18 28 18 38a14 14 0 0 0 28 0C46 28 38 20 32 8Z" fill="#f3c74a" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>
    <path d="M32 22c-3 6-7 10-7 16a7 7 0 0 0 7 7" fill="none" stroke="#9ff0b8" stroke-width="3" stroke-linecap="round"/><circle cx="37" cy="33" r="2.5" fill="#fff"/>`),
};

/** Emblèmes des Voies : le Sceau (œil pourpre dans un sceau de fer), le Pacte (dragon et feuille enlacés). */
const EMBLEMS: Record<Voie, string> = {
  aucune: svg(`<path d="M32 4 56 14v18c0 14-10 23-24 28C18 55 8 46 8 32V14Z" fill="#1f8a63" stroke="${INK}" stroke-width="3"/>
    <path d="M32 16c-7 8-9 14-9 19a9 9 0 0 0 18 0c0-5-2-11-9-19Z" fill="#e6bd4f" stroke="${INK}" stroke-width="2.5"/>`),
  sceau: svg(`<circle cx="32" cy="32" r="27" fill="#2b1426" stroke="${INK}" stroke-width="3"/><circle cx="32" cy="32" r="22" fill="none" stroke="#c99a4a" stroke-width="3" stroke-dasharray="4 3"/>
    <path d="M12 32c6-10 14-14 20-14s14 4 20 14c-6 10-14 14-20 14S18 42 12 32Z" fill="#7a1840" stroke="${INK}" stroke-width="2.5"/>
    <circle cx="32" cy="32" r="7" fill="#ff5a8a" stroke="${INK}" stroke-width="2.5"/><circle cx="32" cy="32" r="2.5" fill="${INK}"/>
    <path d="M32 5v8M32 51v8M5 32h8M51 32h8" stroke="#c99a4a" stroke-width="3"/>`),
  pacte: svg(`<circle cx="32" cy="32" r="27" fill="#0f4a3a" stroke="${INK}" stroke-width="3"/><circle cx="32" cy="32" r="22" fill="none" stroke="#e6bd4f" stroke-width="3"/>
    <path d="M20 46C16 30 26 16 44 14c0 18-10 30-24 32Z" fill="#3cae64" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/>
    <path d="M22 44c6-8 12-16 20-26" stroke="#c8ffd8" stroke-width="2" fill="none" stroke-linecap="round"/>
    <path d="M40 46c-4-2-6-6-4-10 4 0 7 2 8 5 2-3 6-4 8-3-1 5-6 9-12 8Z" fill="#e6bd4f" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>`),
};

function effects(c: EventChoice) {
  const out: { text: string; kind: string }[] = [];
  if (c.faveur) out.push({ text: `${c.faveur > 0 ? "+" : ""}${c.faveur} Faveur de la Secte`, kind: "sceau" });
  if (c.confiance) out.push({ text: `${c.confiance > 0 ? "+" : ""}${c.confiance} Confiance des créatures`, kind: "pacte" });
  for (const [r, n] of Object.entries(c.gain ?? {})) out.push({ text: `${n! > 0 ? "+" : ""}${n} ${r}`, kind: "res" });
  return out;
}

function Gauge({ label, value, kind }: { label: string; value: number; kind: "sceau" | "pacte" | "souillure" }) {
  return (
    <div className={`av-gauge av-gauge-${kind}`} title={`${label} : ${Math.floor(value)} / 100`}>
      <span className="av-gauge-label">{label}</span>
      <span className="av-gauge-track">
        <i style={{ width: `${Math.min(100, value)}%` }} />
        {kind !== "souillure" && <b className="av-gauge-mark" style={{ left: `${VOIES.oathThreshold}%` }} title="Serment possible" />}
        {kind === "souillure" && <b className="av-gauge-mark av-gauge-mark-red" style={{ left: `${VOIES.taintCritical}%` }} title="Souillure critique" />}
      </span>
      <span className="av-gauge-num">{Math.floor(value)}</span>
    </div>
  );
}

export interface VoiesHudProps {
  level: number;
  /** Ressources gagnées (ajoutées aux réserves). */
  onGain: (gain: Gain) => void;
  /** Ressources payées ; renvoie la raison du refus ou undefined. */
  onSpend: (cost: Gain) => string | undefined;
  onNotice: (text: string) => void;
}

export function VoiesHud(p: VoiesHudProps) {
  const s = useSyncExternalStore(voies.subscribe, () => voies.state);
  const event = s.pending ? EVENTS.find(e => e.id === s.pending) : undefined;
  const info = VOIE_INFO[s.voie];
  const [favorsOpen, setFavorsOpen] = useState(false);

  // La conséquence d'une décision s'efface seule.
  useEffect(() => {
    if (!s.outcome) return;
    const t = window.setTimeout(() => voies.dismissOutcome(), 9000);
    return () => window.clearTimeout(t);
  }, [s.outcome]);

  function choose(c: EventChoice) {
    if (!event) return;
    const cost: Gain = {}, gain: Gain = {};
    for (const [r, n] of Object.entries(c.gain ?? {}) as [keyof Gain, number][]) (n < 0 ? cost : gain)[r] = Math.abs(n);
    if (Object.keys(cost).length) {
      const refused = p.onSpend(cost);
      if (refused) { p.onNotice(refused); return; }
    }
    if (Object.keys(gain).length) p.onGain(gain);
    voies.answer(event.id, c.id);
  }

  function swear(v: "sceau" | "pacte") {
    const refused = voies.swear(v);
    if (refused) p.onNotice(refused);
  }

  return (
    <>
      {/* ── Penchant ou Voie jurée ─────────────────────────────────────────────────────────── */}
      <section className={`av-panel av-panel-${s.voie}`} aria-label={info.name}>
        <header>
          <img src={EMBLEMS[s.voie]} alt="" />
          <span>
            <strong className="ah-outline">{info.name}</strong>
            <small>{s.voie === "aucune" ? "Penchant" : s.voie === "sceau" ? "Vassal de la Secte X" : "Allié des créatures"}</small>
          </span>
        </header>
        {s.voie === "aucune" && <>
          <Gauge label="Faveur de la Secte" value={s.faveur} kind="sceau" />
          <Gauge label="Confiance des créatures" value={s.confiance} kind="pacte" />
        </>}
        {s.voie === "sceau" && <>
          <Gauge label="Souillure" value={s.souillure} kind="souillure" />
          <p className="av-perks">
            Production ×{voies.productionFactor().toLocaleString("fr-FR")} · tribut {Math.round(VOIES.tributeShare * 100)} % de l'Éther dans {Math.ceil(s.tributeIn)} s
            {s.tributeTotal > 0 && <> · déjà versé : {Math.floor(s.tributeTotal)}</>}
          </p>
        </>}
        {s.voie === "pacte" && <p className="av-perks">
          Bâtiments régénérés pendant les raids · Sève ×{VOIES.sapDragonBonus.toLocaleString("fr-FR")} si un dragon adulte veille
          {s.punitiveIn !== undefined && <><br /><em>La Secte prépare sa vengeance… ({Math.ceil(s.punitiveIn)} s)</em></>}
        </p>}
        {s.voie === "sceau" && s.starved && <p className="av-perks"><em>Fonderie à l'arrêt : il faut des cristaux.</em></p>}
        {s.voie !== "aucune" && (
          <button className="av-favors-btn" aria-expanded={favorsOpen} onClick={() => setFavorsOpen(o => !o)}>
            Faveurs de la Voie {favorsOpen ? "▴" : "▾"}
          </button>
        )}
        {s.voie !== "aucune" && favorsOpen && (
          <ul className="av-favors">
            {FAVORS.filter(f => f.voie === s.voie).map(f => {
              const left = f.seconds ? voies.boostLeft(f.id) : 0;
              const have = f.voie === "sceau" ? s.ether : s.seve;
              return (
                <li key={f.id}>
                  <span><b>{f.label}</b><small>{f.text}</small></span>
                  <button aria-disabled={left > 0 || have < f.cost}
                    onClick={() => { const r = voies.buyFavor(f.id); p.onNotice(r ?? `${f.label} : accordée.`); }}>
                    {left > 0 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` : <><img src={f.voie === "sceau" ? VOIE_ICONS.ether : VOIE_ICONS.seve} alt="" />{f.cost}</>}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {s.visitors === "presents" && s.voie === "aucune" && !s.sceneOpen && (
          <button className="av-oath-btn" onClick={() => voies.openScene()}>Le Serment t'attend</button>
        )}
        {s.visitors === "arrivent" && <p className="av-perks"><em>Deux visiteurs approchent…</em></p>}
      </section>

      {/* ── Événement à choix ───────────────────────────────────────────────────────────────── */}
      {event && !s.sceneOpen && (
        <section className="av-event" aria-label={event.title}>
          <h3 className="ah-outline">{event.title}</h3>
          <p className="av-speaker">{event.speaker}</p>
          <p className="av-text">« {event.text} »</p>
          <div className="av-choices">
            {event.choices.map(c => (
              <button key={c.id} onClick={() => choose(c)}>
                <strong>{c.label}</strong>
                <span className="av-effects">
                  {effects(c).map(e => <em key={e.text} className={`av-fx av-fx-${e.kind}`}>{e.text}</em>)}
                  {effects(c).length === 0 && <em className="av-fx">Aucun effet</em>}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
      {s.outcome && !event && !s.sceneOpen && (
        <button className="av-outcome" onClick={() => voies.dismissOutcome()}>
          <b>{s.outcome.title}</b> {s.outcome.text}
        </button>
      )}

      {/* ── Scène du Serment ────────────────────────────────────────────────────────────────── */}
      {s.sceneOpen && s.voie === "aucune" && <OathScene level={p.level} onSwear={swear} faveur={s.faveur} confiance={s.confiance} />}
    </>
  );
}

function OathScene(p: { level: number; faveur: number; confiance: number; onSwear: (v: "sceau" | "pacte") => void }) {
  const recap = voies.recap();
  const sealLocked = voies.oathRefusal("sceau");
  const pactLocked = voies.oathRefusal("pacte");
  return (
    <div className="av-scene" role="dialog" aria-label="Le Serment">
      <div className="av-scene-inner">
        <h2 className="ah-outline">Le Serment</h2>
        <p className="av-scene-intro">
          Sur la place du village, deux visiteurs attendent ta réponse. Depuis les Sept Nuits, le ciel d'AEDROMA ne pardonne pas
          aux royaumes sans allié.
        </p>
        {recap.length > 0 && (
          <ul className="av-recap">{recap.map(r => <li key={r}>{r}</li>)}</ul>
        )}
        <div className="av-sides">
          <article className="av-side av-side-sceau">
            <img src={EMBLEMS.sceau} alt="" />
            <h3 className="ah-outline">La Voie du Sceau</h3>
            <p className="av-who">La Voix du Sceau, émissaire de la Secte X</p>
            <blockquote>
              « Survivant. Les Sept Nuits ont prouvé une chose : le ciel appartient à ceux qui ont la force de le tenir.
              Prête serment au Sceau, et nos raffineries feront de tes cristaux de l'Éther. Plus aucun pillard n'osera
              approcher. En échange : un tribut, et ta loyauté. »
            </blockquote>
            <ul className="av-list">
              <li className="av-plus">Production des fermes, du port et de la mine ×{VOIES.sealProduction.toLocaleString("fr-FR")}</li>
              <li className="av-plus">Éther raffiné, la ressource du Sceau, et la Fonderie d'éther pour le produire</li>
              <li className="av-minus">Tribut : la Secte prélève {Math.round(VOIES.tributeShare * 100)} % de l'Éther chaque minute</li>
              <li className="av-minus">Souillure : la fumée monte ; au-delà de {VOIES.taintCritical}, le bonus baisse</li>
              <li className="av-minus">Les créatures fuient l'île</li>
            </ul>
            <div className="av-meter">Faveur de la Secte : <b>{Math.floor(p.faveur)}</b> / {VOIES.oathThreshold}</div>
            <button className="av-swear av-swear-sceau" aria-disabled={!!sealLocked} title={sealLocked} onClick={() => p.onSwear("sceau")}>
              Prêter serment au Sceau
            </button>
            {sealLocked && <small className="av-locked">{sealLocked}</small>}
          </article>
          <article className="av-side av-side-pacte">
            <img src={EMBLEMS.pacte} alt="" />
            <h3 className="ah-outline">La Voie du Pacte</h3>
            <p className="av-who">Maëlis, la Dernière Chanteuse</p>
            <blockquote>
              « Avant la guerre, les dragons chantaient avec nous. Le Pacte s'est brisé dans le feu, mais il peut renaître.
              Renoue-le, et les créatures veilleront sur ton île. La Sève d'Aube coulera de nouveau. Elle ne se force pas :
              elle se mérite. »
            </blockquote>
            <ul className="av-list">
              <li className="av-plus">Les bâtiments se régénèrent pendant les raids</li>
              <li className="av-plus">Sève d'Aube, la ressource du Pacte, et l'Arbre-sanctuaire pour la faire couler (× {VOIES.sapDragonBonus.toLocaleString("fr-FR")} avec un dragon adulte)</li>
              <li className="av-minus">Pas de bonus de production : l'île grandit au rythme de la nature</li>
              <li className="av-minus">La Secte X n'oublie pas un refus : raid punitif</li>
            </ul>
            <div className="av-meter">Confiance des créatures : <b>{Math.floor(p.confiance)}</b> / {VOIES.oathThreshold}</div>
            <button className="av-swear av-swear-pacte" aria-disabled={!!pactLocked} title={pactLocked} onClick={() => p.onSwear("pacte")}>
              Renouer le Pacte
            </button>
            {pactLocked && <small className="av-locked">{pactLocked}</small>}
          </article>
        </div>
        <button className="av-later" onClick={() => voies.notYet(p.level)}>
          Pas encore <small>(les visiteurs reviendront au niveau {p.level + 1})</small>
        </button>
      </div>
    </div>
  );
}
