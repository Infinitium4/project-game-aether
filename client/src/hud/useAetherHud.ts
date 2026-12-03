/// <reference types="vite/client" />
// Branche le HUD sur une scène Aether : fournit les rappels canBuild / onBuildStarted /
// onBuildFinished pour createBuildScene, et prépare toutes les données de <GameHud>.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { IslandEconomy } from "../proto/save";
import * as eco from "./economy";
import { voies } from "../proto/voies";
import type { GameHudProps, HudBubble, HudShopItem } from "./GameHud";
import cristaux from "./icons/cristaux.png";
import villageois from "./icons/villageois.png";
import maison from "./icons/maison.png";
import ferme from "./icons/ferme.png";
import mine from "./icons/mine-de-cristal.png";
import hotel from "./icons/hotel-de-ville.png";
import canon from "./icons/canon.png";
import caserne from "./icons/caserne.png";
import tourArchers from "./icons/tour-archers.png";
import mortier from "./icons/mortier.png";
import dragonnerie from "./icons/dragonnerie.png";
import dragonRouge from "./icons/dragon-rouge.png";
import dragonVert from "./icons/dragon-vert.png";
import fonderieEther from "./icons/fonderie-ether.png";
import arbreSanctuaire from "./icons/arbre-sanctuaire.png";
import extracteur from "./icons/extracteur.png";
import { RESOURCE_SVG } from "./resourceIcons";
import { HOTEL_CAPACITY_PER_LEVEL } from "../proto/upgrades";
import { partie } from "../proto/progression";

export const HUD_ICONS: Record<string, string> = {
  cristaux, bois: RESOURCE_SVG.elixir, pierre: RESOURCE_SVG.pieces, gemmes: RESOURCE_SVG.gemmes, villageois, extracteur,
  "maison": maison, "ferme": ferme, "mine-de-cristal": mine, "hotel-de-ville": hotel, "canon": canon, "caserne": caserne,
  "tour-archers": tourArchers, "mortier": mortier, "dragonnerie": dragonnerie,
  "dragon-rouge": dragonRouge, "dragon-vert": dragonVert,
  "fonderie-ether": fonderieEther, "arbre-sanctuaire": arbreSanctuaire,
  // Pas encore d'icône dédiée pour le port : les pièces des marchands qui s'y amarrent.
  "port": RESOURCE_SVG.pieces,
};

export interface HudBuilding { id: string; label: string; cells?: number; }

export function useAetherHud(buildings: HudBuilding[], villagerMax: number, server?: IslandEconomy) {
  const serverRef = useRef(server);
  serverRef.current = server;
  // Départ : la sauvegarde de partie (ressources, niveau, XP), sinon l'économie de départ (economy.ts).
  const [state, setState] = useState(() => {
    const start = eco.initialEconomy();
    const saved = partie.state.economy;
    return saved ? { ...start, stock: { ...start.stock, ...saved.stock }, level: saved.level, xp: saved.xp } : start;
  });
  const stateRef = useRef(state);
  stateRef.current = state;
  const [tops, setTops] = useState<Record<string, { x: number; y: number; z: number }>>({});
  const [villagers, setVillagers] = useState(0);

  // Sauvegarde des ressources, du niveau et de l'XP (une fois par seconde au plus).
  useEffect(() => {
    const id = window.setTimeout(() => partie.saveEconomy({ stock: state.stock, level: state.level, xp: state.xp }), 1000);
    return () => window.clearTimeout(id);
  }, [state.stock, state.level, state.xp]);
  /** Bâtiments rechargés : leur fin de chantier ne redonne pas d'XP. */
  const restoring = useRef(new Set<string>());

  // Production : une mise à jour par demi-seconde suffit pour l'affichage.
  useEffect(() => {
    let last = performance.now();
    const id = window.setInterval(() => {
      const now = performance.now();
      // Voie du Sceau : les ateliers produisent plus vite (voies.ts) ; la mine du serveur n'est pas concernée.
      setState(s => eco.tick(s, (now - last) / 1000 * voies.productionFactor(), Boolean(serverRef.current)));
      last = now;
    }, 500);
    return () => window.clearInterval(id);
  }, []);

  /** Rappels à passer à createBuildScene (en plus des siens). */
  const sceneCallbacks = useMemo(() => ({
    canBuild: (typeId: string) => {
      const current = stateRef.current;
      const saved = serverRef.current;
      return eco.refusal(saved ? { ...current, stock: { ...current.stock, cristaux: saved.balance } } : current, typeId);
    },
    onRestoreStarted: (key: string, typeId: string) => {
      restoring.current.add(key);
      stateRef.current = { ...stateRef.current, sites: { ...stateRef.current.sites, [key]: typeId } };
      setState(stateRef.current);
    },
    onBuildStarted: (key: string, typeId: string) => {
      stateRef.current = eco.startBuild(stateRef.current, key, typeId);
      setState(stateRef.current);
    },
    onBuildFinished: (key: string, typeId: string, top: { x: number; y: number; z: number }) => {
      if (!(key in stateRef.current.sites)) return; // île vidée pendant le chantier
      const xpBefore = { level: stateRef.current.level, xp: stateRef.current.xp };
      stateRef.current = eco.finishBuild(stateRef.current, key, typeId);
      if (restoring.current.delete(key)) stateRef.current = { ...stateRef.current, ...xpBefore };
      setState(stateRef.current);
      setTops(t => ({ ...t, [key]: top }));
    },
    onVillagers: setVillagers,
  }), []);

  /** Niveau d'un bâtiment (amélioration finie ou rechargée) : production, réserves de l'Hôtel de ville. */
  const levels = useRef<Record<string, number>>({});
  const setLevel = useCallback((key: string, typeId: string, level: number) => {
    const before = levels.current[key] ?? 1;
    levels.current[key] = level;
    let next = stateRef.current;
    const p = next.producers[key];
    if (p) next = { ...next, producers: { ...next.producers, [key]: { ...p, level } } };
    if (typeId === "hotel-de-ville") next = { ...next, capacity: next.capacity + HOTEL_CAPACITY_PER_LEVEL * (level - before) };
    stateRef.current = next;
    setState(next);
  }, []);

  const reset = useCallback(() => {
    // Vider l'île : on garde les ressources et le niveau, on perd chantiers et producteurs.
    levels.current = {};
    stateRef.current = { ...stateRef.current, sites: {}, producers: {}, capacity: eco.BASE_CAPACITY };
    setState(stateRef.current);
    setTops({});
  }, []);

  const collect = useCallback((key: string) => {
    stateRef.current = eco.collect(stateRef.current, key);
    setState(stateRef.current);
  }, []);

  /** Paie un coût (formation de troupes). Renvoie la raison du refus, ou undefined si c'est payé. */
  const pay = useCallback((cost: Partial<eco.Stock>): string | undefined => {
    const next = eco.pay(stateRef.current, cost);
    if (typeof next === "string") return next;
    stateRef.current = next;
    setState(next);
    return undefined;
  }, []);

  /** Rend un coût payé (formation annulée), dans la limite des réserves. */
  const refund = useCallback((cost: Partial<eco.Stock>) => {
    let next = stateRef.current;
    for (const r of eco.RESOURCE_IDS) if (cost[r]) next = eco.addResource(next, r, cost[r]!);
    stateRef.current = next;
    setState(next);
  }, []);

  /** Ressources qui manquent pour ce coût (pour griser les boutons). */
  const lacks = useCallback((cost: Partial<eco.Stock>) => eco.RESOURCE_IDS.some(r => (cost[r] ?? 0) > stateRef.current.stock[r]), []);

  const addResource = useCallback((id: string) => {
    stateRef.current = eco.addResource(stateRef.current, id as eco.ResourceId, 250);
    setState(stateRef.current);
  }, []);

  const effective = server ? { ...state, stock: { ...state.stock, cristaux: server.balance } } : state;
  const serverMines = new Map(server?.mines.map(mine => [mine.id, mine]));
  const busy = Object.keys(state.sites).length;
  const shop: HudShopItem[] = buildings.map(b => {
    const rules = eco.RULES[b.id];
    const lack = eco.missing(effective, b.id);
    const prod = rules?.produces;
    const detail = [b.cells ? `${b.cells}×${b.cells} cases` : "bord de l'île",
      prod && b.id === "mine-de-cristal" ? `+${(server?.perHour ?? Math.round(prod.perMinute * 60))} cristaux/h` :
      prod ? `+${prod.perMinute} ${eco.RESOURCE_LABELS[prod.resource].toLowerCase()}/min` : b.id === "maison" ? "+3 villageois" : b.id === "canon" ? "défend l'île" : b.id === "tour-archers" ? "tir rapide" : b.id === "mortier" ? "dégâts de zone" : b.id === "caserne" ? "forme des troupes" : b.id === "dragonnerie" ? "élève des dragons" : b.id === "fonderie-ether" ? "+20 Éther raffiné/min" : b.id === "arbre-sanctuaire" ? "+15 Sève d'Aube/min" : ""]
      .filter(Boolean).join(" · ");
    return {
      id: b.id, label: b.label, icon: HUD_ICONS[b.id] ?? maison, detail,
      costs: eco.RESOURCE_IDS.filter(r => rules?.cost[r]).map(r => ({ icon: HUD_ICONS[r], amount: rules!.cost[r]!, missing: !!lack[r] })),
      locked: eco.refusal(effective, b.id),
    };
  });

  const bubbles: HudBubble[] = Object.values(state.producers).flatMap(p => {
    const prod = eco.RULES[p.typeId]?.produces;
    const top = tops[p.key];
    if (!prod || !top) return [];
    const remote = server && p.typeId === "mine-de-cristal";
    const stored = remote ? serverMines.get(p.key)?.stored ?? 0 : p.stored;
    const capacity = remote ? server.capacity : prod.storage * eco.levelFactor(p.level);
    if (stored < (p.typeId === "mine-de-cristal" ? 1 : capacity * 0.15)) return [];
    const full = stored >= capacity;
    return [{ key: p.key, world: { ...top, y: top.y + 1.5 }, icon: HUD_ICONS[prod.resource],
      text: full ? "Plein !" : `+${Math.floor(stored)}`, full }];
  });

  const hud: Pick<GameHudProps, "player" | "resources" | "counters" | "shop" | "bubbles" | "onCollect" | "onAddResource"> = {
    player: { name: "Gardien de Sylvaris", level: state.level, xp: state.xp, xpMax: eco.xpForLevel(state.level) },
    resources: eco.RESOURCE_IDS.map(r => ({ id: r, label: eco.RESOURCE_LABELS[r], icon: HUD_ICONS[r], amount: effective.stock[r], max: state.capacity, canAdd: !(server && r === "cristaux") })),
    counters: [
      { id: "villageois", label: "Villageois", icon: villageois, value: `${villagers}/${villagerMax}` },
      { id: "batisseurs", label: "Bâtisseurs occupés", icon: HUD_ICONS["maison"], value: `${busy}/${eco.BUILDERS}` },
    ],
    shop, bubbles, onCollect: collect, onAddResource: addResource,
  };
  return { hud, sceneCallbacks, setLevel, reset, pay, refund, lacks, stock: state.stock, busyBuilders: busy, builders: eco.BUILDERS };
}
