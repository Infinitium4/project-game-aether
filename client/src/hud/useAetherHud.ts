/// <reference types="vite/client" />
// Branche le HUD sur une scène Aether : fournit les rappels canBuild / onBuildStarted /
// onBuildFinished pour createBuildScene, et prépare toutes les données de <GameHud>.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as eco from "./economy";
import type { GameHudProps, HudBubble, HudShopItem } from "./GameHud";
import cristaux from "./icons/cristaux.png";
import bois from "./icons/bois.png";
import pierre from "./icons/pierre.png";
import villageois from "./icons/villageois.png";
import maison from "./icons/maison.png";
import ferme from "./icons/ferme.png";
import mine from "./icons/mine-de-cristal.png";
import hotel from "./icons/hotel-de-ville.png";

export const HUD_ICONS: Record<string, string> = {
  cristaux, bois, pierre, villageois,
  "maison": maison, "ferme": ferme, "mine-de-cristal": mine, "hotel-de-ville": hotel,
  // Pas encore d'icône dédiée pour le port : la pierre qu'il fait venir par bateau.
  "port": pierre,
};

export interface HudBuilding { id: string; label: string; cells?: number; }

export function useAetherHud(buildings: HudBuilding[], villagerMax: number) {
  const [state, setState] = useState(eco.initialEconomy);
  const stateRef = useRef(state);
  stateRef.current = state;
  const [tops, setTops] = useState<Record<string, { x: number; y: number; z: number }>>({});
  const [villagers, setVillagers] = useState(0);

  // Production : une mise à jour par demi-seconde suffit pour l'affichage.
  useEffect(() => {
    let last = performance.now();
    const id = window.setInterval(() => {
      const now = performance.now();
      setState(s => eco.tick(s, (now - last) / 1000));
      last = now;
    }, 500);
    return () => window.clearInterval(id);
  }, []);

  /** Rappels à passer à createBuildScene (en plus des siens). */
  const sceneCallbacks = useMemo(() => ({
    canBuild: (typeId: string) => eco.refusal(stateRef.current, typeId),
    onBuildStarted: (key: string, typeId: string) => {
      stateRef.current = eco.startBuild(stateRef.current, key, typeId);
      setState(stateRef.current);
    },
    onBuildFinished: (key: string, typeId: string, top: { x: number; y: number; z: number }) => {
      if (!(key in stateRef.current.sites)) return; // île vidée pendant le chantier
      stateRef.current = eco.finishBuild(stateRef.current, key, typeId);
      setState(stateRef.current);
      setTops(t => ({ ...t, [key]: top }));
    },
    onVillagers: setVillagers,
  }), []);

  const reset = useCallback(() => {
    // Vider l'île : on garde les ressources et le niveau, on perd chantiers et producteurs.
    stateRef.current = { ...stateRef.current, sites: {}, producers: {}, capacity: eco.BASE_CAPACITY };
    setState(stateRef.current);
    setTops({});
  }, []);

  const collect = useCallback((key: string) => {
    stateRef.current = eco.collect(stateRef.current, key);
    setState(stateRef.current);
  }, []);

  const addResource = useCallback((id: string) => {
    stateRef.current = eco.addResource(stateRef.current, id as eco.ResourceId, 250);
    setState(stateRef.current);
  }, []);

  const busy = Object.keys(state.sites).length;
  const shop: HudShopItem[] = buildings.map(b => {
    const rules = eco.RULES[b.id];
    const lack = eco.missing(state, b.id);
    const prod = rules?.produces;
    const detail = [b.cells ? `${b.cells}×${b.cells} cases` : "bord de l'île",
      prod && b.id === "mine-de-cristal" ? `+${Math.round(prod.perMinute * 60)} cristaux/h` :
      prod ? `+${prod.perMinute} ${eco.RESOURCE_LABELS[prod.resource].toLowerCase()}/min` : b.id === "maison" ? "+3 villageois" : ""]
      .filter(Boolean).join(" · ");
    return {
      id: b.id, label: b.label, icon: HUD_ICONS[b.id] ?? maison, detail,
      costs: eco.RESOURCE_IDS.filter(r => rules?.cost[r]).map(r => ({ icon: HUD_ICONS[r], amount: rules!.cost[r]!, missing: !!lack[r] })),
      locked: eco.refusal(state, b.id),
    };
  });

  const bubbles: HudBubble[] = Object.values(state.producers).flatMap(p => {
    const prod = eco.RULES[p.typeId]?.produces;
    const top = tops[p.key];
    if (!prod || !top || p.stored < (p.typeId === "mine-de-cristal" ? 1 : prod.storage * 0.15)) return [];
    const full = p.stored >= prod.storage;
    return [{ key: p.key, world: { ...top, y: top.y + 1.5 }, icon: HUD_ICONS[prod.resource], text: full ? "Plein !" : `+${Math.floor(p.stored)}`, full }];
  });

  const hud: Pick<GameHudProps, "player" | "resources" | "counters" | "shop" | "bubbles" | "onCollect" | "onAddResource"> = {
    player: { name: "Gardien de Sylvaris", level: state.level, xp: state.xp, xpMax: eco.xpForLevel(state.level) },
    resources: eco.RESOURCE_IDS.map(r => ({ id: r, label: eco.RESOURCE_LABELS[r], icon: HUD_ICONS[r], amount: state.stock[r], max: state.capacity })),
    counters: [
      { id: "villageois", label: "Villageois", icon: villageois, value: `${villagers}/${villagerMax}` },
      { id: "batisseurs", label: "Bâtisseurs occupés", icon: HUD_ICONS["maison"], value: `${busy}/${eco.BUILDERS}` },
    ],
    shop, bubbles, onCollect: collect, onAddResource: addResource,
  };
  return { hud, sceneCallbacks, reset };
}
