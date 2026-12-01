import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { BUILDINGS, ISLAND_FILE, islandFileFromUrl, TROOPS, VILLAGERS, type TroopId } from "./catalog";
import { createBuildScene, type ProtoController } from "./buildScene";
import { Logger } from "@babylonjs/core/Misc/logger";
import { GameHud } from "../hud/GameHud";
import { HUD_ICONS, useAetherHud } from "../hud/useAetherHud";
import { TroopsPanel } from "../hud/TroopsPanel";
import type { TroopSnapshot } from "./troops";
import troupeTerre from "../hud/icons/troupe-terre.png";
import troupeCiel from "../hud/icons/troupe-ciel.png";
import troupePolice from "../hud/icons/troupe-police.png";
import { clearSavedIsland, harvestMine, readIsland, saveBuilding, type IslandEconomy } from "./save";
import "./proto.css";

const TROOP_ICONS: Record<TroopId, string> = { terre: troupeTerre, ciel: troupeCiel, police: troupePolice };

/** Erreurs d'affichage (shaders, chargements) recopiées à l'écran pour pouvoir les signaler. */
const renderErrors: string[] = [];
const errorListeners = new Set<() => void>();
function pushError(text: string) {
  if (renderErrors.includes(text) || renderErrors.length > 6) return;
  renderErrors.push(text);
  errorListeners.forEach(l => l());
}
Logger.OnNewCacheEntry = entry => {
  const box = document.createElement("div");
  box.innerHTML = entry;
  const text = box.textContent ?? entry;
  if (/error/i.test(text)) pushError(JSON.stringify(text).slice(1, -1).slice(0, 400));
};
window.addEventListener("error", e => pushError(String(e.message).slice(0, 300)));

function Prototype() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const controller = useRef<ProtoController>(undefined);
  const [status, setStatus] = useState("Démarrage…");
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const [selected, setSelected] = useState<string>();
  const [count, setCount] = useState({ placed: 0, total: 0 });
  const [, refresh] = useState(0);
  const [project, setProject] = useState<ProtoController["project"]>();
  const [economy, setEconomy] = useState<IslandEconomy>();
  const mutation = useRef(false);
  const revision = useRef(0);
  const [busy, setBusy] = useState(false);
  const { hud, sceneCallbacks, reset, pay, refund, lacks } = useAetherHud(BUILDINGS, VILLAGERS.max, economy);
  /** Armée (caserne, troupes, file) et menu de la caserne. */
  const [army, setArmy] = useState<TroopSnapshot>();
  const [barracksOpen, setBarracksOpen] = useState(false);
  const [notice, setNotice] = useState<string>();
  /** undefined : sauvegarde pas encore vérifiée ; true : active ; false : mode local. */
  const [saving, setSaving] = useState<boolean>();
  const savingRef = useRef(false);
  /** Son coupé ? Suivi ici pour l'afficher dans les réglages du HUD (touche M ou bouton). */
  const [muted, setMuted] = useState(false);
  /** Rejoue un raccourci clavier de la scène (T : raid test, M : son) depuis un bouton du HUD. */
  const pressSceneKey = (key: string) => {
    canvasRef.current?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    canvasRef.current?.focus();
  };
  useEffect(() => {
    const canvas = canvasRef.current;
    const onKey = (e: KeyboardEvent) => { if (e.key.toLowerCase() === "m") setMuted(m => !m); };
    canvas?.addEventListener("keydown", onKey);
    return () => canvas?.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    const l = () => refresh(n => n + 1);
    errorListeners.add(l);
    return () => { errorListeners.delete(l); };
  }, []);

  useEffect(() => {
    const abort = new AbortController();
    createBuildScene(canvasRef.current!, {
      onStatus: setStatus,
      onPlacedCount: (placed, total) => setCount({ placed, total }),
      onReady: () => setReady(true),
      onSelectionChange: setSelected,
      ...sceneCallbacks,
      onTroops: setArmy,
      onOpenBarracks: () => setBarracksOpen(true),
      onBuildRequest: async (typeId, pose) => {
        if (mutation.current) throw new Error("Une autre action est en cours.");
        // La caserne n'est pas encore connue du serveur de sauvegarde : elle reste locale pour l'instant.
        if (!savingRef.current || typeId === "caserne") return undefined;
        mutation.current = true;
        revision.current++;
        setBusy(true);
        try {
          const result = await saveBuilding(typeId, pose, abort.signal);
          if (!abort.signal.aborted) {
            setEconomy(previous => previous && { ...previous, balance: result.balance });
            setError("");
          }
          return result;
        } finally {
          revision.current++;
          mutation.current = false;
          if (!abort.signal.aborted) setBusy(false);
        }
      },
    }, abort.signal)
      .then(async c => {
        if (abort.signal.aborted) return;
        controller.current = c;
        setProject(() => c.project);
        // Bâtiments sauvegardés sur le serveur (sans serveur : mode local, sans sauvegarde).
        const saved = islandFileFromUrl() === ISLAND_FILE ? await readIsland(abort.signal) : undefined;
        if (abort.signal.aborted) return;
        savingRef.current = saved !== undefined;
        setSaving(saved !== undefined);
        setEconomy(saved?.economy);
        if (saved?.buildings.length) c.restore(saved.buildings);
      })
      .catch(e => { if (!abort.signal.aborted) setError(`Impossible de charger le prototype : ${e?.message ?? e}`); });
    return () => { abort.abort(); controller.current = undefined; };
  }, [sceneCallbacks]);

  const train = (id: string) => {
    const t = TROOPS.find(x => x.id === id);
    const c = controller.current;
    if (!t || !c) return;
    const refused = c.troopRefusal(t.id) ?? pay(t.cost);
    if (refused) { setNotice(refused); return; }
    c.train(t.id);
    setNotice(undefined);
  };
  const cancel = (id: string) => {
    const t = TROOPS.find(x => x.id === id);
    if (!t || !controller.current?.cancelTraining(t.id)) return;
    refund(t.cost); // formation annulée : remboursée
  };

  useEffect(() => {
    if (!saving) return;
    const abort = new AbortController();
    const timer = window.setInterval(async () => {
      if (mutation.current) return;
      const current = revision.current;
      try {
        const saved = await readIsland(abort.signal);
        if (!abort.signal.aborted && saved && current === revision.current) setEconomy(saved.economy);
      } catch {
        // Keep the last confirmed balance while the server is temporarily unavailable.
      }
    }, 5000);
    return () => { abort.abort(); window.clearInterval(timer); };
  }, [saving]);

  async function collect(key: string) {
    const mine = economy?.mines.find(item => item.id === key);
    if (!mine) { hud.onCollect(key); return; }
    if (mutation.current || mine.stored === 0) return;
    mutation.current = true;
    revision.current++;
    try {
      const result = await harvestMine(key, mine.version);
      setEconomy(result.economy);
      setError("");
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    } finally {
      revision.current++;
      mutation.current = false;
    }
  }

  return (
    <main className="proto">
      <canvas ref={canvasRef} />
      <GameHud
        {...hud}
        counters={[...hud.counters.slice(0, 1), { id: "batiments", label: "Bâtiments", icon: "", value: String(count.placed) }, ...hud.counters.slice(1)]}
        onRaid={() => pressSceneKey("t")}
        onBarracks={army && army.barracks > 0 ? () => setBarracksOpen(o => !o) : undefined}
        barracksBadge={army?.queue.length}
        onToggleSound={() => pressSceneKey("m")}
        muted={muted}
        ready={ready && saving !== undefined && !busy}
        selectedId={selected}
        status={error || notice || status}
        errors={renderErrors}
        project={project}
        onSelect={id => controller.current?.select(id)}
        onCollect={key => void collect(key)}
        onClear={count.placed > 0 && !busy ? async () => {
          if (mutation.current) return;
          mutation.current = true;
          revision.current++;
          setBusy(true);
          try {
            if (savingRef.current) {
              await clearSavedIsland();
              setEconomy(previous => previous && { ...previous, mines: [] });
            }
            controller.current?.clearIsland();
            reset();
            setError("");
          } catch (error) {
            setError(error instanceof Error ? error.message : String(error));
          } finally {
            revision.current++;
            mutation.current = false;
            setBusy(false);
          }
        } : undefined}
        help={<>
          <p><b>Boutique</b> : choisis un bâtiment, puis clique sur la grille pour le poser.</p>
          <p><b>R</b> : tourner · <b>Échap</b> ou clic droit : annuler.</p>
          <p>Clic gauche glissé : tourner la vue · clic droit glissé : déplacer · molette : zoom.</p>
          <p>Clique les bulles au-dessus de la ferme, de la mine et du port pour récolter.</p>
          <p><b>Canon de défense</b> : il vise et tire seul sur les navires de la Secte X. <b>T</b> : lancer un raid · <b>M</b> : couper le son.</p>
          <p><b>Caserne</b> : clique dessus (ou sur le bouton Caserne) pour former des soldats de terre (patrouilles en escouade), des soldats de mer et d'air (ils servent les canons) et des gardes du village (rondes).</p>
          {saving !== undefined && <p>{saving
            ? "Sauvegarde active : tes bâtiments restent après un rechargement."
            : "Mode local, sans sauvegarde pour cette session."}</p>}
        </>}
      >
        {barracksOpen && army && army.barracks > 0 && (
          <TroopsPanel
            total={army.total} cap={army.cap} barracks={army.barracks} crewed={army.crewed} cannons={army.cannons} squads={army.squads}
            cards={TROOPS.map(t => ({
              id: t.id, label: t.label, icon: TROOP_ICONS[t.id], role: t.role, seconds: t.seconds, count: army.counts[t.id],
              costs: Object.entries(t.cost).map(([r, n]) => ({ icon: HUD_ICONS[r], amount: n ?? 0, missing: lacks({ [r]: n }) })),
              locked: controller.current?.troopRefusal(t.id) ?? (lacks(t.cost) ? "Pas assez de ressources." : undefined),
            }))}
            queue={army.queue.map(q => ({ ...q, icon: TROOP_ICONS[q.id] }))}
            onTrain={train}
            onCancel={cancel}
            onClose={() => setBarracksOpen(false)}
          />
        )}
      </GameHud>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<Prototype />);
