import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { BUILD_SECONDS, BUILDINGS, CREATURES, ISLAND_FILE, islandFileFromUrl, TROOPS, VILLAGERS, type CreatureId, type TroopId } from "./catalog";
import { DefensePanel } from "../hud/DefensePanel";
import { createBuildScene, type ProtoController } from "./buildScene";
import { Logger } from "@babylonjs/core/Misc/logger";
import { GameHud } from "../hud/GameHud";
import { HUD_ICONS, useAetherHud } from "../hud/useAetherHud";
import { TroopsPanel } from "../hud/TroopsPanel";
import type { TroopSnapshot } from "./troops";
import type { CreatureSnapshot } from "./creatures";
import { CreaturesPanel } from "../hud/CreaturesPanel";
import troupeTerre from "../hud/icons/troupe-terre.png";
import troupeCiel from "../hud/icons/troupe-ciel.png";
import troupePolice from "../hud/icons/troupe-police.png";
import { clearSavedIsland, harvestMine, readIsland, saveBuilding, type IslandEconomy } from "./save";
import { VoiesHud, VOIE_ICONS } from "../hud/VoiesHud";
import { voies, VOIES, VOIE_INFO } from "./voies";
import { gemmes } from "./gemmes";
import { finishTutorial, newGame, partie, progression, tutoEvents, tutorialWanted } from "./progression";
import { Tutorial, TutorialGuard } from "../hud/Tutorial";
import { VisitPanel } from "../hud/VisitPanel";
import { visitId } from "./cloudSave";
import { levelStats, upgradeCost, upgradeSeconds, BUILDING_MAX } from "./upgrades";

// Nom de la Dragonnerie selon la Voie choisie.
const DRAGONRY_NAME: Record<string, string | undefined> = { sceau: "Fosse de dressage", pacte: "Sanctuaire des dragons" };
import "./proto.css";

const TROOP_ICONS: Record<TroopId, string> = { terre: troupeTerre, ciel: troupeCiel, police: troupePolice, templier: troupeTerre, gardien: troupeTerre };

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
  const { hud, sceneCallbacks, setLevel, reset, pay, refund, lacks, busyBuilders, builders } = useAetherHud(BUILDINGS, VILLAGERS.max, economy);
  /** Voies d'AEDROMA : Penchant, Serment, Voie jurée (voies.ts). */
  const vs = useSyncExternalStore(voies.subscribe, () => voies.state);
  useEffect(() => { voies.level = hud.player.level; progression.noteLevel(hud.player.level); }, [hud.player.level]);
  /** Tutoriel de départ (une seule fois ; ?tuto=1 pour le rejouer) et bâtiment qu'il autorise. */
  const [tutoOn, setTutoOn] = useState(tutorialWanted);
  const [tutoFocus, setTutoFocus] = useState<string>();
  const voieResource = vs.voie === "sceau"
    ? { id: "ether", label: "Éther raffiné", icon: VOIE_ICONS.ether, amount: vs.ether, max: VOIES.storage, canAdd: true }
    : vs.voie === "pacte" ? { id: "seve", label: "Sève d'Aube", icon: VOIE_ICONS.seve, amount: vs.seve, max: VOIES.storage, canAdd: true } : undefined;
  /** Gemmes (monnaie premium) : gratuites avec le bouton + tant qu'il n'y a pas de boutique payante. */
  const gems = useSyncExternalStore(gemmes.subscribe, () => gemmes.amount);
  const gemsResource = { id: "gemmes", label: "Gemmes (gratuites pour l'instant)", icon: HUD_ICONS.gemmes, amount: gems, max: 99999, canAdd: true };
  /** Canon sélectionné (clic dessus) : panneau niveau / Améliorer. */
  const [defenseKey, setDefenseKey] = useState<string>();
  /** Autre bâtiment sélectionné (clic dessus) : panneau niveau / Améliorer. */
  const [buildingKey, setBuildingKey] = useState<string>();
  useEffect(() => {
    if (!defenseKey && !buildingKey) return;
    const id = window.setInterval(() => refresh(n => n + 1), 500);
    return () => window.clearInterval(id);
  }, [defenseKey, buildingKey]);
  /** Armée (caserne, troupes, file) et menu de la caserne. */
  const [army, setArmy] = useState<TroopSnapshot>();
  const [barracksOpen, setBarracksOpen] = useState(false);
  /** Élevage de la Dragonnerie et son menu. */
  const [brood, setBrood] = useState<CreatureSnapshot>();
  const [dragonryOpen, setDragonryOpen] = useState(false);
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
      onBuildStarted: (key, typeId) => { sceneCallbacks.onBuildStarted(key, typeId); tutoEvents.emit({ kind: "started", typeId }); },
      onBuildFinished: (key, typeId, top) => { sceneCallbacks.onBuildFinished(key, typeId, top); tutoEvents.emit({ kind: "finished", typeId, top }); },
      onTroops: setArmy,
      onOpenBuilding: key => { if (visitId) return; setBuildingKey(key); setDefenseKey(undefined); setBarracksOpen(false); setDragonryOpen(false); },
      onRaidEnd: victory => tutoEvents.emit({ kind: "raid", victory }),
      onSurvivors: () => tutoEvents.emit({ kind: "survivors" }),
      onLevel: (key, typeId, level) => { setLevel(key, typeId, level); tutoEvents.emit({ kind: "level", typeId, level }); },
      onOpenBarracks: () => { if (visitId) return; setBuildingKey(undefined); setBarracksOpen(true); setDefenseKey(undefined); setDragonryOpen(false); },
      onOpenDefense: key => { if (visitId) return; setBuildingKey(undefined); setDefenseKey(key); setBarracksOpen(false); setDragonryOpen(false); },
      onCreatures: setBrood,
      onOpenDragonry: () => { if (visitId) return; setDragonryOpen(true); setBarracksOpen(false); setDefenseKey(undefined); },
      // Réparation des ruines après un raid (coût payé sur les réserves du HUD).
      pay: cost => pay(cost),
      onCoins: n => refund({ pierre: n }),
      onBuildRequest: async (typeId, pose) => {
        if (mutation.current) throw new Error("Une autre action est en cours.");
        // La caserne et la Dragonnerie ne sont pas encore connues du serveur de sauvegarde : elles restent locales.
        if (!savingRef.current || typeId === "caserne" || typeId === "dragonnerie" || typeId === "extracteur" || BUILDINGS.find(b => b.id === typeId)?.voie) {
          // Sauvegarde de partie du navigateur : le bâtiment reste après un rechargement.
          const id = `local-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
          partie.addBuilding({ ...pose, id, buildingId: typeId, readyAt: Date.now() + BUILD_SECONDS * 1000 });
          return { id, remainingMs: BUILD_SECONDS * 1000 };
        }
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
        // Nouvelle partie : l'île du serveur repart vide elle aussi.
        if (newGame && saved?.buildings.length) { await clearSavedIsland(); saved.buildings = []; }
        if (abort.signal.aborted) return;
        // Bâtiments du serveur + bâtiments gardés dans la sauvegarde de partie du navigateur.
        const local = partie.state.buildings.map(b => ({ ...b, remainingMs: Math.max(0, b.readyAt - Date.now()) }));
        const all = [...(saved?.buildings ?? []), ...local];
        if (all.length) c.restore(all);
      })
      .catch(e => { if (!abort.signal.aborted) setError(`Impossible de charger le prototype : ${e?.message ?? e}`); });
    return () => { abort.abort(); controller.current = undefined; };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- pay est stable (useCallback sans dépendance)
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
  const hatch = (id: string) => {
    const t = CREATURES.find(x => x.id === id);
    const c = controller.current;
    if (!t || !c) return;
    const refused = c.creatureRefusal(t.id as CreatureId) ?? pay(t.cost);
    if (refused) { setNotice(refused); return; }
    const failed = c.hatchCreature(t.id as CreatureId);
    if (failed) { refund(t.cost); setNotice(failed); return; }
    setNotice(undefined);
  };
  const upgradeCannon = (key: string) => {
    const c = controller.current;
    const info = c?.defenseInfo(key);
    if (!c || !info?.next) return;
    const refused = c.upgradeRefusal(key)
      ?? (busyBuilders + c.upgradingCount() >= builders ? "Tous les bâtisseurs sont occupés : attends la fin d'un chantier." : undefined)
      ?? pay(info.next.cost);
    if (refused) { setNotice(refused); return; }
    const failed = c.upgrade(key);
    if (failed) { refund(info.next.cost); setNotice(failed); return; }
    setNotice(undefined);
  };
  const upgradeBuilding = (key: string) => {
    const c = controller.current;
    const info = c?.buildingInfo(key);
    if (!c || !info) return;
    const cost = upgradeCost(info.typeId, info.level + 1);
    const refused = c.levelRefusal(key)
      ?? (busyBuilders + c.upgradingCount() >= builders ? "Tous les bâtisseurs sont occupés : attends la fin d'un chantier." : undefined)
      ?? pay(cost);
    if (refused) { setNotice(refused); return; }
    const failed = c.upgradeBuilding(key);
    if (failed) { refund(cost); setNotice(failed); return; }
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
    tutoEvents.emit({ kind: "collect" });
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
    <main className={visitId ? "proto visiting" : "proto"} data-voie={vs.voie}>
      <canvas ref={canvasRef} />
      <GameHud
        {...hud}
        player={{ ...hud.player, name: VOIE_INFO[vs.voie].title }}
        resources={[...hud.resources, gemsResource, ...(voieResource ? [voieResource] : [])]}
        shop={hud.shop.filter(item => { const v = BUILDINGS.find(b => b.id === item.id)?.voie; return !v || v === vs.voie; })
          .map(item => item.id === "dragonnerie" && DRAGONRY_NAME[vs.voie] ? { ...item, label: DRAGONRY_NAME[vs.voie]! } : item)
          .map(item => ({ ...item, locked: (tutoOn && item.id !== tutoFocus ? "Écoute d'abord Maëlis." : undefined)
            ?? progression.lockReason(item.id, hud.player.level) ?? item.locked }))}
        onAddResource={id => (id === "gemmes" ? gemmes.add(gemmes.FREE_GIFT) : id === "ether" || id === "seve" ? voies.addVoieResource(250) : hud.onAddResource?.(id))}
        counters={[...hud.counters.slice(0, 1), { id: "batiments", label: "Bâtiments", icon: "", value: String(count.placed) },
          ...hud.counters.slice(1).map(k => k.id === "batisseurs" ? { ...k, value: `${busyBuilders + (controller.current?.upgradingCount() ?? 0)}/${builders}` } : k)]}
        onRaid={() => pressSceneKey("t")}
        onBarracks={army && army.barracks > 0 ? () => setBarracksOpen(o => !o) : undefined}
        barracksBadge={army?.queue.length}
        dragonryLabel={DRAGONRY_NAME[vs.voie] === "Sanctuaire des dragons" ? "Sanctuaire" : DRAGONRY_NAME[vs.voie] ? "Fosse" : undefined}
        onDragonry={brood && brood.nests > 0 ? () => setDragonryOpen(o => !o) : undefined}
        dragonryBadge={brood?.creatures.filter(b => b.stage !== "adulte").length}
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
            partie.clearBuildings();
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
          <p><b>Défenses</b> : elles visent et tirent seules sur les navires de la Secte X. <b>Canon</b> : boulets puissants · <b>Tour d'archers</b> : baliste à tir rapide, un soldat de terre y monte · <b>Mortier</b> : obus en cloche, dégâts de zone. <b>T</b> : lancer un raid · <b>M</b> : couper le son.</p>
          <p><b>Canon</b> : clique dessus pour voir son niveau et l'<b>améliorer</b> (10 niveaux : canon de bronze 1-4, tourelle double 5-9, artillerie navale 10).</p>
          <p><b>Dragonnerie</b> (Fosse de dressage pour le Sceau, Sanctuaire des dragons pour le Pacte) : clique dessus (ou sur le bouton Dragonnerie) pour faire éclore un œuf de dragon rouge ou vert. L'œuf éclot, le bébé grandit dans le nid, puis l'adulte s'envole, fait des rondes et revient sur son perchoir. Pendant un raid, il crache du feu sur les navires.</p>
          <p><b>Voies d'AEDROMA</b> : réponds aux événements (l'œuf, les pillards, la forêt, les écailles) pour faire monter la <b>Faveur de la Secte</b> ou la <b>Confiance des créatures</b>. Au niveau {VOIES.visitorsLevel}, la Voix du Sceau et Maëlis viennent te demander ton <b>Serment</b> (30 dans la jauge de la Voie choisie). Le Sceau produit plus vite mais paie un tribut et pollue ; le Pacte soigne ses bâtiments pendant les raids.</p>
          <p><b>Caserne</b> : clique dessus (ou sur le bouton Caserne) pour former des soldats de terre (patrouilles en escouade), des soldats de mer et d'air (ils servent canons et mortiers) et des gardes du village (rondes).</p>
          {saving !== undefined && <p>{saving
            ? "Sauvegarde active : tes bâtiments restent après un rechargement."
            : "Mode local, sans sauvegarde pour cette session."}</p>}
        </>}
      >
        {buildingKey && (() => {
          const c = controller.current;
          const info = c?.buildingInfo(buildingKey);
          if (!c || !info) return null;
          const type = BUILDINGS.find(b => b.id === info.typeId);
          const label = info.typeId === "dragonnerie" ? DRAGONRY_NAME[vs.voie] ?? type?.label : type?.label;
          const next = info.level < BUILDING_MAX ? info.level + 1 : undefined;
          const now = levelStats(info.typeId, info.level), after = next ? levelStats(info.typeId, next) : [];
          const cost = next ? upgradeCost(info.typeId, next) : {};
          const busy = busyBuilders + c.upgradingCount() >= builders;
          return (
            <DefensePanel
              title={label ?? "Bâtiment"} icon={HUD_ICONS[info.typeId] ?? HUD_ICONS.maison} level={info.level} max={BUILDING_MAX}
              name={`Niveau ${info.level} sur ${BUILDING_MAX} · plafond actuel ${info.cap} (Hôtel de ville)`}
              nextName={next ? `${label} niveau ${next}` : undefined}
              stats={now.map((s, i) => ({ label: s.label, now: s.value, next: after[i]?.value }))}
              costs={Object.entries(cost).map(([r, a]) => ({ icon: HUD_ICONS[r], amount: a ?? 0, missing: lacks({ [r]: a }) }))}
              seconds={next ? upgradeSeconds(next) : undefined}
              upgrading={info.upgrading}
              locked={c.levelRefusal(buildingKey) ?? (busy ? "Tous les bâtisseurs sont occupés." : lacks(cost) ? "Pas assez de ressources." : undefined)}
              onUpgrade={() => upgradeBuilding(buildingKey)}
              onClose={() => setBuildingKey(undefined)}
            />
          );
        })()}
        {defenseKey && (() => {
          const info = controller.current?.defenseInfo(defenseKey);
          if (!info) return null;
          const l = info.level, n = info.next;
          const busy = busyBuilders + (controller.current?.upgradingCount() ?? 0) >= builders;
          const num = (v: number, d = 0) => v.toLocaleString("fr-FR", { maximumFractionDigits: d });
          return (
            <DefensePanel
              icon={HUD_ICONS.canon} level={l.level} max={info.max} name={l.name} nextName={n?.name}
              stats={[
                { label: "Dégâts par salve", now: num(l.damage, 2), next: n && num(n.damage, 2) },
                { label: "Portée", now: `${l.range} m`, next: n && `${n.range} m` },
                { label: "Temps de recharge", now: `${num(l.reload, 1)} s`, next: n && `${num(n.reload, 1)} s` },
                { label: "Points de vie", now: String(l.hp), next: n && String(n.hp) },
              ]}
              costs={n ? Object.entries(n.cost).map(([r, a]) => ({ icon: HUD_ICONS[r], amount: a ?? 0, missing: lacks({ [r]: a }) })) : []}
              seconds={n?.seconds}
              upgrading={info.upgrading}
              locked={controller.current?.upgradeRefusal(defenseKey)
                ?? (busy ? "Tous les bâtisseurs sont occupés." : n && lacks(n.cost) ? "Pas assez de ressources." : undefined)}
              onUpgrade={() => upgradeCannon(defenseKey)}
              onPreview={import.meta.env.DEV ? lvl => controller.current?.previewLevel(defenseKey, lvl) : undefined}
              onClose={() => setDefenseKey(undefined)}
            />
          );
        })()}
        {tutoOn && ready && project && (
          <TutorialGuard onError={() => { setTutoOn(false); setTutoFocus(undefined); setNotice("Le tutoriel a rencontré un problème : il est mis en pause. Recharge la page pour le reprendre."); }}>
          <Tutorial
            selectedId={selected}
            camera={controller.current}
            onGift={gift => refund(gift)}
            onFocus={setTutoFocus}
            onFinish={() => { finishTutorial(); setTutoOn(false); setTutoFocus(undefined); }}
          />
          </TutorialGuard>
        )}
        <VisitPanel />
        {!visitId && <VoiesHud
          level={hud.player.level}
          onGain={gain => refund(gain)}
          onSpend={cost => pay(cost)}
          onNotice={text => setNotice(text)}
        />}
        {dragonryOpen && brood && brood.nests > 0 && (
          <CreaturesPanel
            cap={brood.cap} nests={brood.nests} title={DRAGONRY_NAME[vs.voie]}
            cards={CREATURES.map(t => ({
              id: t.id, label: t.label, icon: HUD_ICONS[t.id], role: t.role, hatch: t.hatch, grow: t.grow, count: brood.counts[t.id],
              costs: Object.entries(t.cost).map(([r, n]) => ({ icon: HUD_ICONS[r], amount: n ?? 0, missing: lacks({ [r]: n }) })),
              locked: controller.current?.creatureRefusal(t.id) ?? (lacks(t.cost) ? "Pas assez de ressources." : undefined),
            }))}
            brood={brood.creatures.map(b => ({ ...b, icon: HUD_ICONS[b.id] }))}
            onHatch={hatch}
            onClose={() => setDragonryOpen(false)}
          />
        )}
        {barracksOpen && army && army.barracks > 0 && (
          <TroopsPanel
            total={army.total} cap={army.cap} barracks={army.barracks} crewed={army.crewed} cannons={army.cannons} squads={army.squads}
            cards={TROOPS.filter(t => !t.voie || t.voie === vs.voie).map(t => ({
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
