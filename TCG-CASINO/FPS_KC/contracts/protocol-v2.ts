import type { Id, Vector3, Snapshot as BaseSnapshot, Match as BaseMatch } from './protocol';
export type Mode = 'capture_the_flag' | 'red_vs_blue' | 'battle_royale' | 'deathmatch';
export type PlayableMode = Exclude<Mode, 'battle_royale'>;
export type MapId = 'epsi-nantes' | 'nantes-chateau' | 'depot' | 'range';
export type Phase = 'waiting' | 'countdown' | 'running' | 'finished';
export interface Settings { mode: Mode; squad_size: 1 | 2 | 3 | 4; team_count: number }
export interface CreateMatch { name: string; mode: PlayableMode; squad_size: Settings['squad_size']; team_count?: number; map_id?: MapId }
export interface Match extends Omit<BaseMatch, 'status' | 'max_players'>, Settings { max_players: number | null; status: Phase; protocol_version: 2; practice: boolean; map_id: MapId | null; host_player_id: Id | null }
export interface Team { team_id: number; color: 'red' | 'blue' | null; score: number; player_ids: Id[]; alive_count: number }
export interface Roster {
  skin_id: string;
  player_id: Id; team_id: number; kills: number; deaths: number; connected: boolean; alive: boolean;
  respawn_at_ms: number | null; reload_ends_at_ms: number | null; last_processed_shot_sequence: number;
}
export interface Flag {
  team_id: number; status: 'at_base' | 'carried' | 'dropped'; position: Vector3;
  carrier_id: Id | null; return_at_ms: number | null;
}
export interface Shot { shooter_id: Id; shot_sequence: number; tick: number; origin: Vector3; direction: Vector3; hit_player_id: Id | null; applied_damage: number }
export interface Game extends Settings {
  practice: boolean; invulnerable: boolean;
  map_id: MapId | null; host_player_id: Id | null;
  phase: Phase; countdown_ends_at_ms: number | null; started_at_ms: number | null; ends_at_ms: number | null;
  score_limit: number | null; teams: Team[]; roster: Roster[]; flags: Flag[];
  zone: { center: Vector3; radius: number; damage_per_second: 10 } | null;
  result: { winner_team_id: number | null; reason: 'score_limit' | 'time_limit' | 'forfeit' | 'last_team_standing' | 'mutual_elimination' } | null;
  recent_shots: Shot[];
}
export interface Snapshot extends BaseSnapshot { game: Game }
export type WeaponKind = 'pistol' | 'ak' | 'shotgun' | 'sniper';
export type Rarity = 'common' | 'rare' | 'ultra_rare' | 'epic' | 'legendary';
export type ClientMessage = { protocol_version: 2 } & (
  | { type: 'authenticate'; ticket: string }
  | { type: 'join'; match_id: Id; display_name: string; team_id?: number }
  | { type: 'input'; sequence: number; move_x: number; move_z: number; jump: boolean }
  | { type: 'leave' } | { type: 'ping'; nonce: number }
  | { type: 'start_match' }
  | { type: 'fire'; shot_sequence: number; direction: Vector3; weapon?: WeaponKind; rarity?: Rarity } | { type: 'reload' }
);
export type WsErrorCode = import('./protocol').WsErrorCode | 'invalid_team' | 'team_full' | 'match_locked'
  | 'not_running' | 'player_eliminated' | 'invalid_shot' | 'cooldown' | 'no_ammo' | 'reloading'
  | 'unauthorized' | 'already_authenticated' | 'https_required' | 'auth_unavailable' | 'auth_busy'
  | 'database_unavailable' | 'account_already_joined' | 'not_host' | 'not_enough_players';
export type ServerMessage = { protocol_version: 2 } & (
  | { type: 'authenticated'; player_id: Id; user_id: Id; display_name: string }
  | { type: 'hello'; player_id: Id; identity: 'temporary'; max_message_bytes: 2048; max_messages_per_second: 120 }
  | { type: 'joined'; player_id: Id; tick_hz: number; snapshot_hz: number; snapshot: Snapshot }
  | { type: 'snapshot'; snapshot: Snapshot } | { type: 'left'; match_id: Id }
  | { type: 'pong'; nonce: number } | { type: 'error'; error: { code: WsErrorCode; message: string } }
);
