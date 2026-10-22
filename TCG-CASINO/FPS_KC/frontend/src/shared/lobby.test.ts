import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CHOICE, loadLobbyChoice, matchingLobbies, saveLobbyChoice } from './lobby';
import type { MatchInfo } from '../game/network/protocol';

afterEach(() => vi.unstubAllGlobals());
describe('multiplayer lobby selection', () => {
  const room: MatchInfo = { practice: false, match_id: 'one', name: 'Arena', mode: 'deathmatch', squad_size: 4, team_count: 2,
    map_id: 'depot', host_player_id: 'host', status: 'waiting', player_count: 1, min_players: 2, max_players: null };
  const choice = { mode: 'deathmatch', squadSize: 4, mapId: 'depot' } as const;
  it('never mixes maps, modes or team sizes and excludes launched/full rooms', () => {
    const wrongRooms: MatchInfo[] = [
      { ...room, map_id: 'range' }, { ...room, mode: 'red_vs_blue' }, { ...room, squad_size: 3 },
      { ...room, status: 'countdown' }, { ...room, status: 'running' }, { ...room, max_players: 1 },
      { ...room, mode: 'battle_royale' },
    ];
    expect(matchingLobbies(wrongRooms, choice)).toEqual([]);
    const populated = { ...room, match_id: 'two', player_count: 3 };
    expect(matchingLobbies([room, populated, ...wrongRooms], choice)).toEqual([populated, room]);
  });
  it('restores squad choices and rejects retired modes and invalid settings', () => {
    let raw: string | null = null;
    vi.stubGlobal('localStorage', { getItem: () => raw, setItem: (_: string, value: string) => { raw = value; } });
    saveLobbyChoice(choice);
    expect(loadLobbyChoice()).toEqual(choice);
    for (const invalid of ['{', 'null', '{}', JSON.stringify({ ...choice, mode: 'battle_royale' }),
      JSON.stringify({ ...choice, squadSize: 5 }), JSON.stringify({ ...choice, mapId: 'battle-royale' })]) {
      raw = invalid; expect(loadLobbyChoice()).toEqual(DEFAULT_CHOICE);
    }
  });
});
