/** Public wire types v1. Internal Rust structures are not part of this API.
 * Validate runtime data using websocket.schema.json. All numbers are finite;
 * sequence/tick/nonce/time are safe integers, sequence starts at 1.
 */
export type Id = string;
export interface Vector3 { x: number; y: number; z: number }
export interface Player {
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
export interface Snapshot {
  match_id: Id;
  tick: number;
  server_time_ms: number;
  players: Player[];
}
export type ClientMessage = { protocol_version: 1 } & (
  | { type: "join"; match_id: Id; display_name: string }
  | { type: "input"; sequence: number; move_x: number; move_z: number; jump: boolean }
  | { type: "leave" }
  | { type: "ping"; nonce: number }
);
export type WsErrorCode = "invalid_message" | "unsupported_version" | "invalid_name"
  | "not_found" | "match_full" | "already_joined" | "not_joined"
  | "invalid_sequence" | "rate_limited" | "shutting_down";
export type ServerMessage = { protocol_version: 1 } & (
  | { type: "hello"; player_id: Id; identity: "temporary"; max_message_bytes: 2048; max_messages_per_second: 120 }
  | { type: "joined"; player_id: Id; tick_hz: number; snapshot_hz: number; snapshot: Snapshot }
  | { type: "snapshot"; snapshot: Snapshot }
  | { type: "left"; match_id: Id }
  | { type: "pong"; nonce: number }
  | { type: "error"; error: { code: WsErrorCode; message: string } }
);
export interface Match {
  match_id: Id;
  name: string;
  min_players: number;
  max_players: number;
  player_count: number;
  status: "active";
  tick_hz: number;
  snapshot_hz: number;
}
