import type { ArenaMap, MatchInfo, PlayableMode, SquadSize } from '../game/network/protocol';

export const MODES = [
  { id: 'deathmatch', label: 'Match à mort', short: 'Élimination', description: 'Marque des points avec ton équipe. La première à 15 éliminations gagne.', accent: '#ffd344' },
  { id: 'red_vs_blue', label: 'Rouge contre bleu', short: 'Affrontement', description: 'Deux camps, un objectif : atteindre 20 éliminations avant l’adversaire.', accent: '#ff748b' },
  { id: 'capture_the_flag', label: 'Capture du drapeau', short: 'Objectif', description: 'Vole le drapeau adverse et ramène-le à ta base. Trois captures pour gagner.', accent: '#75e0d0' },
] as const;
export const FORMATS = [
  { size: 1, label: 'Solo' }, { size: 2, label: 'Duo' },
  { size: 3, label: 'Trio' }, { size: 4, label: 'Squad' },
] as const;
export const ARENAS = [
  { id: 'epsi-nantes', label: 'Campus EPSI', description: 'Salles, couloirs et combats à plusieurs étages.', tag: 'INTÉRIEUR', color: '#639dcf' },
  { id: 'nantes-chateau', label: 'Nantes · Le château', description: 'La ville, les remparts et le miroir d’eau.', tag: 'URBAIN', color: '#c19b65' },
  { id: 'depot', label: 'Dépôt de conteneurs', description: 'Des lignes de tir courtes, des passages et des hauteurs.', tag: 'ARÈNE', color: '#d57e58' },
  { id: 'range', label: 'Stand de tir', description: 'Un terrain ouvert pour des duels de précision.', tag: 'PRÉCISION', color: '#7da580' },
] as const;

export interface LobbyChoice { mode: PlayableMode; squadSize: SquadSize; mapId: ArenaMap }
const KEY = 'kc.lobby.v1';
export const DEFAULT_CHOICE: LobbyChoice = { mode: 'deathmatch', squadSize: 1, mapId: 'epsi-nantes' };

export function loadLobbyChoice(): LobbyChoice {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<LobbyChoice> | null;
    if (value && MODES.some(mode => mode.id === value.mode)
      && FORMATS.some(format => format.size === value.squadSize) && ARENAS.some(map => map.id === value.mapId)) {
      return { mode: value.mode as PlayableMode, squadSize: value.squadSize as SquadSize, mapId: value.mapId as ArenaMap };
    }
  } catch { /* Invalid or unavailable storage: use the default lobby. */ }
  return { ...DEFAULT_CHOICE };
}

export function saveLobbyChoice(choice: LobbyChoice): void {
  try { localStorage.setItem(KEY, JSON.stringify(choice)); } catch { /* Current selection still works. */ }
}

export function matchingLobbies(matches: readonly MatchInfo[], choice: LobbyChoice): MatchInfo[] {
  return matches.filter(match => match.mode === choice.mode && match.squad_size === choice.squadSize
    && match.map_id === choice.mapId && match.status === 'waiting'
    && (match.max_players === null || match.player_count < match.max_players))
    .sort((a, b) => b.player_count - a.player_count || a.match_id.localeCompare(b.match_id));
}
