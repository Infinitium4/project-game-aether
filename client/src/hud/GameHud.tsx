// HUD Aether : organisation « jeu de construction de royaume » (profil en haut à gauche, royaume au
// centre, ressources empilées à droite, raccourcis à gauche, Attaquer en bas à gauche, Boutique en
// bas à droite), habillé aux couleurs de Sylvaris (émeraude, turquoise, ivoire, or, bois, pierre).
// Composant d'affichage seul : il ne connaît ni Babylon ni la scène. Le jeu lui donne des données et
// des rappels ; les bulles suivent la caméra via la fonction `project`.
// Règle : un bouton dont la fonction n'existe pas encore est marqué « Bientôt » (cadenas, grisé) et
// ne fait qu'afficher un message ; il ne simule jamais une fonction absente.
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
  /** Lance le raid de test de la Secte X (même effet que la touche T). */
  onRaid?: () => void;
  /** Coupe / remet le son (même effet que la touche M). */
  onToggleSound?: () => void;
  muted?: boolean;
  /** Bouton « Caserne » (menu des troupes), affiché quand une caserne existe. */
  onBarracks?: () => void;
  /** Petit nombre sur le bouton Caserne (troupes à l'entraînement). */
  barracksBadge?: number;
  /** Bouton « Dragonnerie » (élevage des créatures), affiché quand une Dragonnerie existe. */
  onDragonry?: () => void;
  /** Nom du bouton Dragonnerie (change selon la Voie). */
  dragonryLabel?: string;
  /** Petit nombre sur le bouton Dragonnerie (œufs et bébés en cours d'élevage). */
  dragonryBadge?: number;
  /** Panneaux supplémentaires du jeu (menu de la caserne), affichés dans le HUD. */
  children?: ReactNode;
}

// Espace normale entre les milliers : l'espace fine insécable du français manque à la police du HUD.
const fmt = (n: number) => Math.floor(n).toLocaleString("fr-FR").replace(/\s/g, " ");

/** Icône dessinée pour certains compteurs (sinon l'image fournie par le jeu). */
const COUNTER_ICONS: Record<string, IconName> = { batisseurs: "hammer", batiments: "castle" };

type Panel = "shop" | "help" | "settings" | undefined;

export function GameHud(p: GameHudProps) {
  const [panel, setPanel] = useState<Panel>();
  const [toast, setToast] = useState<string>();
  const toastTimer = useRef<number>(undefined);
  const shopOpen = panel === "shop";
  const toggle = (which: Exclude<Panel, undefined>) => setPanel(v => (v === which ? undefined : which));

  function soon(what: string) {
    setToast(`${what} : bientôt disponible.`);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(undefined), 2200);
  }
  useEffect(() => () => window.clearTimeout(toastTimer.current), []);
  useEffect(() => { if (p.selectedId) setPanel(undefined); }, [p.selectedId]);
  useEffect(() => {
    if (!panel) return;
    const close = (e: KeyboardEvent) => { if (e.key === "Escape") setPanel(undefined); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [panel]);

  const affordable = p.shop.filter(s => !s.locked).length;
  const selected = p.shop.find(s => s.id === p.selectedId);
  const xpPct = Math.min(100, 100 * p.player.xp / Math.max(1, p.player.xpMax));
  const xpLeft = Math.max(0, p.player.xpMax - p.player.xp);

  return (
    <div className="ah-root">
      {/* ── Haut gauche : profil ─────────────────────────────────────────────────────────── */}
      <section className="ah-player" aria-label="Joueur">
        <div className="ah-level" title={`Niveau ${p.player.level}`}>
          <span className="ah-level-num">{p.player.level}</span>
        </div>
        <div className="ah-player-plate">
          <strong className="ah-outline ah-player-name">{p.player.name}</strong>
          <div className="ah-xp" title={`${p.player.xp} / ${p.player.xpMax} points d'expérience`}>
            <Icon name="star" className="ah-xp-star" />
            <div className="ah-xp-track">
              <i style={{ width: `${xpPct}%` }} />
              <span>{p.player.xp} / {p.player.xpMax}</span>
            </div>
          </div>
          <small className="ah-xp-next">Niveau {p.player.level + 1} dans {xpLeft} XP</small>
        </div>
      </section>

      {/* ── Haut centre : état du royaume ──────────────────────────────────────────────────── */}
      <section className="ah-kingdom" aria-label="Royaume">
        {p.counters.map(c => (
          <div key={c.id} className={`ah-stat ah-stat-${c.id}`} title={c.label}>
            <span className="ah-stat-icon">
              {COUNTER_ICONS[c.id] ? <Icon name={COUNTER_ICONS[c.id]} /> : <img src={c.icon} alt="" />}
            </span>
            <span className="ah-stat-text">
              <b className="ah-outline">{c.value}</b>
              <small>{c.label}</small>
            </span>
          </div>
        ))}
      </section>

      {/* ── Haut droite : ressources ─────────────────────────────────────────────────────────── */}
      <section className="ah-resources" aria-label="Ressources">
        {p.resources.map(r => {
          const pct = Math.min(100, 100 * r.amount / Math.max(1, r.max));
          const full = r.amount >= r.max;
          return (
            <div key={r.id} className={`ah-res ah-res-${r.id}${full ? " ah-res-full" : ""}`} title={`${r.label} : ${fmt(r.amount)} / ${fmt(r.max)}`}>
              {p.onAddResource && r.canAdd !== false ? (
                <button className="ah-plus" aria-label={`Ajouter des ${r.label.toLowerCase()} (essai)`} title={`Ajouter 250 ${r.label.toLowerCase()} (essai)`}
                  onClick={() => p.onAddResource!(r.id)}>
                  <Icon name="plus" />
                </button>
              ) : <span className="ah-plus-gap" />}
              <div className="ah-res-frame">
                <small className="ah-res-max">{full ? "Plein" : "Max"} : {fmt(r.max)}</small>
                <div className="ah-res-track">
                  <i style={{ width: `${pct}%` }} />
                  <span className="ah-outline">{fmt(r.amount)}</span>
                </div>
              </div>
              <span className="ah-res-medal"><img src={r.icon} alt={r.label} /></span>
            </div>
          );
        })}
      </section>

      {/* ── Colonne gauche : raccourcis ──────────────────────────────────────────────────────── */}
      <nav className="ah-left" aria-label="Raccourcis">
        <RoundButton icon="mail" label="Messages" locked onClick={() => soon("Messagerie")} />
        <RoundButton icon="alliance" label="Alliance" locked onClick={() => soon("Alliance et discussion")} />
        <RoundButton icon="calendar" label="Événements" locked onClick={() => soon("Événements")} />
        <RoundButton icon="map" label="Carte" locked onClick={() => soon("Carte des îles")} />
      </nav>

      {/* ── Bas gauche : combat ──────────────────────────────────────────────────────────────── */}
      <nav className="ah-bottom-left" aria-label="Combat">
        <button className="ah-big ah-attack" onClick={() => soon("Attaque d'autres îles")} title="Attaquer une autre île (bientôt disponible)">
          <span className="ah-big-face">
            <Icon name="swords" className="ah-big-icon" />
          </span>
          <span className="ah-big-label ah-outline">Attaquer</span>
          <em className="ah-ribbon">Bientôt</em>
        </button>
        {p.onRaid && <RoundButton icon="shield" label="Raid test" hint="T" onClick={p.onRaid} />}
        {p.onBarracks && (
          <span className="ah-badged">
            <RoundButton icon="castle" label="Caserne" onClick={p.onBarracks} />
            {!!p.barracksBadge && <b className="ah-pip">{p.barracksBadge}</b>}
          </span>
        )}
        {p.onDragonry && (
          <span className="ah-badged">
            <RoundButton icon="star" label={p.dragonryLabel ?? "Dragonnerie"} onClick={p.onDragonry} />
            {!!p.dragonryBadge && <b className="ah-pip">{p.dragonryBadge}</b>}
          </span>
        )}
      </nav>

      {/* ── Bas droite : boutique et actions ─────────────────────────────────────────────────── */}
      <nav className="ah-bottom-right" aria-label="Royaume et réglages">
        <div className="ah-tools">
          <RoundButton icon="quest" label="Quêtes" locked onClick={() => soon("Quêtes")} />
          <RoundButton icon="settings" label="Réglages" active={panel === "settings"} onClick={() => toggle("settings")} />
          {p.help && <RoundButton icon="help" label="Aide" active={panel === "help"} onClick={() => toggle("help")} />}
        </div>
        <button className="ah-big ah-shop" disabled={!p.ready} aria-expanded={shopOpen} onClick={() => toggle("shop")}>
          <span className="ah-big-face">
            <Icon name="shop" className="ah-big-icon" />
          </span>
          <span className="ah-big-label ah-outline">Boutique</span>
          {affordable > 0 && <b className="ah-pip" title={`${affordable} bâtiment(s) constructible(s)`}>{affordable}</b>}
        </button>
      </nav>

      {/* ── Messages au centre ───────────────────────────────────────────────────────────────── */}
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

      {panel === "help" && p.help && (
        <aside className="ah-popover ah-help"><h3>Comment jouer</h3>{p.help}</aside>
      )}
      {panel === "settings" && (
        <aside className="ah-popover ah-settings" aria-label="Réglages">
          <h3>Réglages</h3>
          {p.onToggleSound && (
            <button className="ah-option" onClick={p.onToggleSound}>
              <Icon name={p.muted ? "mute" : "sound"} />
              <span>{p.muted ? "Son coupé" : "Son activé"}<small>Touche M</small></span>
            </button>
          )}
          {p.onRaid && (
            <button className="ah-option" onClick={p.onRaid}>
              <Icon name="shield" />
              <span>Lancer un raid test<small>Touche T · il faut une défense</small></span>
            </button>
          )}
          <button className="ah-option ah-option-danger" disabled={!p.onClear} onClick={() => { p.onClear?.(); setPanel(undefined); }}>
            <Icon name="reset" />
            <span>Vider l'île<small>{p.onClear ? "Retire tous les bâtiments" : "Aucun bâtiment posé"}</small></span>
          </button>
        </aside>
      )}
      {p.errors && p.errors.length > 0 && (
        <aside className="ah-errors" role="alert">{p.errors.map(e => <p key={e}>{e}</p>)}</aside>
      )}

      {/* ── Panneau boutique ─────────────────────────────────────────────────────────────────── */}
      {shopOpen && <div className="ah-backdrop" onClick={() => setPanel(undefined)} />}
      {shopOpen && (
        <section className="ah-shop-panel" aria-label="Bâtiments à construire">
          <header>
            <h2 className="ah-outline">Boutique · Bâtiments</h2>
            <button className="ah-close" aria-label="Fermer" onClick={() => setPanel(undefined)}><Icon name="close" /></button>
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
      {p.children}
    </div>
  );
}

function RoundButton(props: { icon: IconName; label: string; onClick: () => void; active?: boolean; locked?: boolean; hint?: string }) {
  const title = props.locked ? `${props.label} (bientôt disponible)` : props.hint ? `${props.label} (touche ${props.hint})` : props.label;
  return (
    <button className={`ah-round${props.locked ? " ah-locked" : ""}`} aria-label={title} title={title}
      aria-pressed={props.active} onClick={props.onClick}>
      <span className="ah-round-face"><Icon name={props.icon} /></span>
      {props.locked && <span className="ah-round-lock"><Icon name="lock" /></span>}
      <span className="ah-round-label ah-outline">{props.label}</span>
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
