import { useSyncExternalStore } from 'react';
import type { Mode, Phase, ResultReason } from '../network/protocol';

export interface TeamView {
  id: number;
  name: string;
  css: string;
  score: number;
  alive: number;
  size: number;
}

export interface ScoreRow {
  name: string;
  team: number;
  css: string;
  kills: number;
  deaths: number;
  alive: boolean;
  connected: boolean;
  me: boolean;
}

/** État affiché par `NetHud` (phase, scores, minuteurs). Mis à jour sur changement seulement. */
export interface NetState {
  matchName: string;
  mode: Mode;
  phase: Phase;
  playerCount: number;
  /** secondes restantes avant le départ / avant la fin, `null` si sans objet */
  countdownS: number | null;
  remainingS: number | null;
  scoreLimit: number | null;
  teams: TeamView[];
  rows: ScoreRow[];
  myTeam: number;
  respawnS: number | null;
  zoneRadius: number | null;
  /** résultat : texte prêt à afficher + vrai si mon équipe gagne */
  resultText: string;
  resultWin: boolean | null;
  showScores: boolean;
  pingMs: number;
  /** message de fin de connexion (serveur coupé…) */
  disconnected: string;
  notice: string;
}

const initial: NetState = {
  matchName: '',
  mode: 'deathmatch',
  phase: 'waiting',
  playerCount: 0,
  countdownS: null,
  remainingS: null,
  scoreLimit: null,
  teams: [],
  rows: [],
  myTeam: 0,
  respawnS: null,
  zoneRadius: null,
  resultText: '',
  resultWin: null,
  showScores: false,
  pingMs: 0,
  disconnected: '',
  notice: '',
};

export const MODE_LABEL: Record<Mode, string> = {
  capture_the_flag: 'CAPTURE DU DRAPEAU',
  red_vs_blue: 'ROUGE CONTRE BLEU',
  battle_royale: 'BATTLE ROYALE',
  deathmatch: 'MATCH À MORT',
};

export const REASON_LABEL: Record<ResultReason, string> = {
  score_limit: 'limite de score atteinte',
  time_limit: 'temps écoulé',
  forfeit: 'forfait',
  last_team_standing: 'dernière équipe en vie',
  mutual_elimination: 'élimination mutuelle',
};

export class NetStore {
  private state: NetState = { ...initial };
  private listeners = new Set<() => void>();

  getSnapshot = (): NetState => this.state;

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  patch(p: Partial<NetState>): void {
    let changed = false;
    for (const k of Object.keys(p) as (keyof NetState)[]) {
      if (this.state[k] !== p[k]) {
        changed = true;
        break;
      }
    }
    if (!changed) return;
    this.state = { ...this.state, ...p };
    this.listeners.forEach((l) => l());
  }
}

export function useNet(store: NetStore): NetState {
  return useSyncExternalStore(store.subscribe, store.getSnapshot);
}
