/**
 * Types du protocole serveur v2 (voir `contracts/protocol-v2.ts` et `contracts/modes-v2.md`,
 * qui font foi). Recopiés ici car le front-end ne compile que `src/`.
 */
export type Id = string;
export interface Vector3 { x: number; y: number; z: number }

/** Minimum de joueurs pour lancer une partie ; il n'y a pas de maximum. */
export const MIN_PLAYERS = 2;

export type Mode ='capture_the_flag' | 'red_vs_blue' | 'battle_royale' | 'deathmatch';
export type PlayableMode = Exclude<Mode, 'battle_royale'>;
export type SquadSize = 1 | 2 | 3 | 4;
export type ArenaMap = 'epsi-nantes' | 'nantes-chateau' | 'depot' | 'range';
export type Phase = 'waiting' | 'countdown' | 'running' | 'finished';

export interface MatchInfo {
  practice: boolean;
  match_id: Id;
  name: string;
  min_players: number;
  /** `null` : pas de limite haute */
  max_players: number | null;
  player_count: number;
  status: Phase;
  mode: Mode;
  squad_size: SquadSize;
  team_count: number;
  map_id: ArenaMap | null;
  host_player_id: Id | null;
}

export interface CreateMatch {
  name: string;
  mode: PlayableMode;
  squad_size: SquadSize;
  team_count?: number;
  map_id?: ArenaMap;
}

export interface NetPlayer {
  player_id: Id;
  display_name: string;
  position: Vector3;
  velocity: Vector3;
  grounded: boolean;
  health: number;
  shield: number;
  ammo: number;
  last_processed_sequence: number;
}

export interface Team { team_id: number; color: 'red' | 'blue' | null; score: number; player_ids: Id[]; alive_count: number }

export interface RosterEntry {
  player_id: Id;
  skin_id: string;
  team_id: number;
  kills: number;
  deaths: number;
  connected: boolean;
  alive: boolean;
  respawn_at_ms: number | null;
  reload_ends_at_ms: number | null;
  last_processed_shot_sequence: number;
}

export interface Flag {
  team_id: number;
  status: 'at_base' | 'carried' | 'dropped';
  position: Vector3;
  carrier_id: Id | null;
  return_at_ms: number | null;
}

export interface Shot {
  shooter_id: Id;
  shot_sequence: number;
  tick: number;
  origin: Vector3;
  direction: Vector3;
  hit_player_id: Id | null;
  applied_damage: number;
}

export type ResultReason = 'score_limit' | 'time_limit' | 'forfeit' | 'last_team_standing' | 'mutual_elimination';

export interface GameState {
  practice: boolean;
  invulnerable: boolean;
  mode: Mode;
  map_id: ArenaMap | null;
  host_player_id: Id | null;
  squad_size: number;
  team_count: number;
  phase: Phase;
  countdown_ends_at_ms: number | null;
  started_at_ms: number | null;
  ends_at_ms: number | null;
  score_limit: number | null;
  teams: Team[];
  roster: RosterEntry[];
  flags: Flag[];
  zone: { center: Vector3; radius: number; damage_per_second: number } | null;
  result: { winner_team_id: number | null; reason: ResultReason } | null;
  recent_shots: Shot[];
}

export interface Snapshot {
  match_id: Id;
  tick: number;
  server_time_ms: number;
  players: NetPlayer[];
  game: GameState;
}

export type ClientMessage = { protocol_version: 2 } & (
  | { type: 'authenticate'; ticket: string }
  | { type: 'join'; match_id: Id; display_name: string; team_id?: number }
  | { type: 'input'; sequence: number; move_x: number; move_z: number; jump: boolean }
  | { type: 'leave' }
  | { type: 'ping'; nonce: number }
  | { type: 'fire'; shot_sequence: number; direction: Vector3; weapon?: string; rarity?: string }
  | { type: 'reload' }
  | { type: 'start_match' }
);

export type ServerMessage = { protocol_version: 2 } & (
  | { type: 'authenticated'; player_id: Id; user_id: Id; display_name: string }
  | { type: 'hello'; player_id: Id }
  | { type: 'joined'; player_id: Id; tick_hz: number; snapshot_hz: number; snapshot: Snapshot }
  | { type: 'snapshot'; snapshot: Snapshot }
  | { type: 'left'; match_id: Id }
  | { type: 'pong'; nonce: number }
  | { type: 'error'; error: { code: string; message: string } }
);

/** Constantes de simulation du serveur (contracts/README.md, modes-v2.md). */
export const SERVER = {
  speed: 6,
  gravity: 20,
  jumpSpeed: 8,
  bound: 50,
  eyeHeight: 1.5,
  maxHealth: 100,
  maxShield: 50,
  magSize: 30,
  fireIntervalS: 0.2,
  hitscanRange: 80,
} as const;
