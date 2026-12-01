// HUD Aether, style « jeu de base » aux couleurs de Sylvaris (émeraude, turquoise, ivoire, or,
// violet floral). Composant d'affichage seul : il ne connaît ni Babylon ni la scène. Le jeu lui
// donne des données et des rappels ; les bulles suivent la caméra via la fonction `project`.
import { useEffect, useRef, useState, type ReactNode } from "react";
import "./hud.css";
import { Icon, type IconName } from "./icons";

export interface HudResource { id: string; label: string; icon: string; amount: number; max: number; canAdd?: boolean; }
export interface HudCounter { id: string; label: string; icon: string; value: string; }
export interface HudCost { icon: string; amount: number; missing: boolean; }
export interface HudShopItem {
  id: string; label: string; icon: string; detail: string; costs: HudCost[];
  /** Raison d'indisponibilité affichée sur la carte, ou undefined. */
  locked?: string;
}
export interface HudBubble {
  key: string;
  /** Point du monde au-dessus du bâtiment. */
  world: { x: number; y: number; z: number };
  icon: string;
  text: string;
  full: boolean;
}

export interface GameHudProps {
  ready: boolean;
  player: { name: string; level: number; xp: number; xpMax: number };
  resources: HudResource[];
  counters: HudCounter[];
  shop: HudShopItem[];
  selectedId?: string;
  bubbles: HudBubble[];
  status?: string;
  /** Lignes d'erreur techniques (affichées discrètement en bas à gauche). */
  errors?: string[];
  help?: ReactNode;
  project?: (x: number, y: number, z: number) => { x: number; y: number; visible: boolean };
  onSelect: (id: string | undefined) => void;
  onCollect: (key: string) => void;
  onAddResource?: (id: string) => void;
  onClear?: () => void;
}

// Espace normale entre les milliers : l'espace fine insécable du français manque à la police du HUD.
const fmt = (n: number) => Math.floor(n).toLocaleString("fr-FR").replace(/\s/g, " ");

export function GameHud(p: GameHudProps) {
  const [shopOpen, setShopOpen] = useState(false);
  const [toast, setToast] = useState<string>();
  const [helpOpen, setHelpOpen] = useState(false);
  const toastTimer = useRef<number>(undefined);

  function soon(what: string) {
    setToast(`${what} : bientôt disponible.`);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(undefined), 2200);
  }
  useEffect(() => () => window.clearTimeout(toastTimer.current), []);
  useEffect(() => { if (p.selectedId) setShopOpen(false); }, [p.selectedId]);
  useEffect(() => {
    if (!shopOpen) return;
    const close = (e: KeyboardEvent) => { if (e.key === "Escape") setShopOpen(false); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [shopOpen]);

  const affordable = p.shop.filter(s => !s.locked).length;
  const selected = p.shop.find(s => s.id === p.selectedId);

  return (
    <div className="ah-root">
      {/* Haut gauche : joueur */}
      <section className="ah-player" aria-label="Joueur">
        <div className="ah-level" title="Niveau"><span>{p.player.level}</span></div>
        <div className="ah-player-info">
          <strong className="ah-outline">{p.player.name}</strong>
          <div className="ah-xp" title={`${p.player.xp} / ${p.player.xpMax} expérience`}>
            <i style={{ width: `${Math.min(100, 100 * p.player.xp / Math.max(1, p.player.xpMax))}%` }} />
            <span>{p.player.xp} / {p.player.xpMax}</span>
          </div>
        </div>
      </section>

      {/* Haut centre : compteurs (villageois, bâtisseurs…) */}
      <section className="ah-counters" aria-label="Village">
        {p.counters.map(c => (
          <div key={c.id} className="ah-counter" title={c.label}>
            <img src={c.icon} alt="" />
            <span className="ah-outline">{c.value}</span>
          </div>
        ))}
      </section>

      {/* Haut droite : ressources */}
      <section className="ah-resources" aria-label="Ressources">
        {p.resources.map(r => (
          <div key={r.id} className={`ah-res ah-res-${r.id}`} title={`${r.label} : ${fmt(r.amount)} / ${fmt(r.max)}`}>
            {p.onAddResource && r.canAdd !== false && (
              <button className="ah-plus" aria-label={`Ajouter des ${r.label.toLowerCase()} (essai)`} onClick={() => p.onAddResource!(r.id)}>
                <Icon name="plus" />
              </button>
            )}
            <div className="ah-res-bar">
              <i style={{ width: `${Math.min(100, 100 * r.amount / Math.max(1, r.max))}%` }} />
              <span className="ah-outline">{fmt(r.amount)}</span>
              {r.amount >= r.max && <em>max</em>}
            </div>
            <small className="ah-cap">Max {fmt(r.max)}</small>
            <img className="ah-res-icon" src={r.icon} alt={r.label} />
          </div>
        ))}
      </section>

      {/* Côté gauche */}
      <nav className="ah-left" aria-label="Social">
        <RoundButton icon="mail" label="Messages" onClick={() => soon("Messages")} />
        <RoundButton icon="chat" label="Discussion" onClick={() => soon("Discussion du clan")} />
      </nav>

      {/* Bas gauche : attaque */}
      <nav className="ah-bottom-left" aria-label="Combat">
        <button className="ah-attack" onClick={() => soon("Attaque")}>
          <Icon name="swords" />
          <span className="ah-outline">Attaque !</span>
        </button>
        <RoundButton small icon="map" label="Carte des îles" onClick={() => soon("Carte des îles")} />
        <RoundButton small icon="calendar" label="Événements" onClick={() => soon("Événements")} />
      </nav>

      {/* Bas droite : outils + boutique */}
      <nav className="ah-bottom-right" aria-label="Construction">
        <div className="ah-tools">
          <RoundButton small icon="help" label="Aide" active={helpOpen} onClick={() => setHelpOpen(v => !v)} />
          {p.onClear && <RoundButton small icon="reset" label="Vider l'île" onClick={p.onClear} />}
        </div>
        <button className="ah-shop" disabled={!p.ready} aria-expanded={shopOpen} onClick={() => setShopOpen(v => !v)}>
          <Icon name="shop" />
          <span className="ah-outline">Boutique</span>
          {affordable > 0 && <b className="ah-pip">{affordable}</b>}
        </button>
      </nav>

      {/* Messages au centre */}
      <div className="ah-messages" aria-live="polite">
        {selected && (
          <div className="ah-placing">
            <img src={selected.icon} alt="" />
            <span><b>{selected.label}</b><small>Clique sur la grille · <kbd>R</kbd> tourner</small></span>
            <button onClick={() => p.onSelect(undefined)}>Annuler <kbd>Échap</kbd></button>
          </div>
        )}
        {/* Pendant une pose, le bandeau ci-dessus suffit : on ne garde que les refus. */}
        {(() => {
          const text = toast ?? (selected && p.status && !/^Impossible/.test(p.status) ? undefined : p.status);
          return text && <p key={text} className="ah-toast">{text}</p>;
        })()}
      </div>

      {helpOpen && p.help && <aside className="ah-help"><h3>Comment jouer</h3>{p.help}</aside>}
      {p.errors && p.errors.length > 0 && (
        <aside className="ah-errors" role="alert">{p.errors.map(e => <p key={e}>{e}</p>)}</aside>
      )}

      {/* Panneau boutique */}
      {shopOpen && <div className="ah-backdrop" onClick={() => setShopOpen(false)} />}
      {shopOpen && (
        <section className="ah-shop-panel" aria-label="Bâtiments à construire">
          <header>
            <h2 className="ah-outline">Bâtiments</h2>
            <button className="ah-close" aria-label="Fermer" onClick={() => setShopOpen(false)}><Icon name="close" /></button>
          </header>
          <div className="ah-cards">
            {p.shop.map(s => (
              <button key={s.id} className={`ah-card ah-card-${s.id}`} aria-disabled={!!s.locked} title={s.locked}
                onClick={() => { if (!s.locked) p.onSelect(s.id); }}>
                <span className="ah-card-art"><img src={s.icon} alt="" /></span>
                <strong className="ah-outline">{s.label}</strong>
                <small>{s.detail}</small>
                <span className="ah-costs">
                  {s.costs.map(c => (
                    <span key={c.icon} className={c.missing ? "ah-missing" : ""}><img src={c.icon} alt="" />{fmt(c.amount)}</span>
                  ))}
                </span>
                {s.locked && <em className="ah-lock">{s.locked}</em>}
              </button>
            ))}
          </div>
        </section>
      )}

      <Bubbles bubbles={p.bubbles} project={p.project} onCollect={p.onCollect} />
    </div>
  );
}

function RoundButton(props: { icon: IconName; label: string; onClick: () => void; small?: boolean; active?: boolean }) {
  return (
    <button className={`ah-round${props.small ? " ah-small" : ""}`} aria-label={props.label} title={props.label}
      aria-pressed={props.active} onClick={props.onClick}>
      <Icon name={props.icon} />
    </button>
  );
}

/** Bulles au-dessus des bâtiments, repositionnées à chaque image sans repasser par React. */
function Bubbles({ bubbles, project, onCollect }: { bubbles: HudBubble[]; project?: GameHudProps["project"]; onCollect: (key: string) => void }) {
  const refs = useRef(new Map<string, HTMLButtonElement>());
  const list = useRef(bubbles);
  list.current = bubbles;
  useEffect(() => {
    if (!project) return;
    let raf = 0;
    const loop = () => {
      for (const b of list.current) {
        const el = refs.current.get(b.key);
        if (!el) continue;
        const s = project(b.world.x, b.world.y, b.world.z);
        el.style.display = s.visible ? "" : "none";
        el.style.transform = `translate(${s.x}px, ${s.y}px) translate(-50%, -100%)`;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [project]);
  return (
    <div className="ah-bubbles">
      {bubbles.map(b => (
        <button key={b.key} className={`ah-bubble${b.full ? " ah-full" : ""}`}
          ref={el => { if (el) refs.current.set(b.key, el); else refs.current.delete(b.key); }}
          title="Cliquer pour récolter" onClick={() => onCollect(b.key)}>
          <img src={b.icon} alt="" />
          <span>{b.text}</span>
        </button>
      ))}
    </div>
  );
}
