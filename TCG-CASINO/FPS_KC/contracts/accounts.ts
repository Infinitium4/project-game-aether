import type { Id } from './protocol';
import type { Mode, Team } from './protocol-v2';

/** ISO 8601 UTC timestamp, e.g. 2026-10-21T12:00:00Z. */
export type Timestamp = string;
export interface Profile {
  is_admin: boolean;
  user_id: Id; username: string; display_name: string; bio: string;
  avatar_color: string; created_at: Timestamp; updated_at: Timestamp;
}
export interface Captcha { captcha_id: string; svg: string }
export interface Register { username: string; password: string; display_name?: string; captcha_id: string; captcha_answer: string }
export interface AdminSession { access_token: string; token_type: 'Bearer'; expires_at: Timestamp }
export interface AdminOverview {
  accounts: number; new_accounts_24h: number; active_sessions: number; matches_played: number; live_matches: number;
}
export interface AdminAccount {
  user_id: Id; username: string; display_name: string; created_at: Timestamp; active_sessions: number; matches: number;
}
export interface Login { username: string; password: string }
export interface ChangePassword { current_password: string; new_password: string }
export interface ProfilePatch { display_name?: string; bio?: string; avatar_color?: string }
export interface Session {
  /** Empty for X-FPS-Browser-Session: 1; the credential is an HttpOnly cookie. */
  access_token: string; token_type: 'Bearer'; expires_at: Timestamp; profile: Profile;
}
export interface WebSocketTicket { ticket: string; expires_at: Timestamp }
export interface Stats { matches_played: number; wins: number; draws: number; kills: number; deaths: number }
export interface Participant {
  player_id: Id; user_id: Id | null; display_name: string;
  team_id: number; kills: number; deaths: number;
}
export interface StoredResult {
  match_id: Id; mode: Mode; squad_size: 1 | 2 | 3 | 4; team_count: number;
  winner_team_id: number | null;
  reason: 'score_limit' | 'time_limit' | 'forfeit' | 'last_team_standing' | 'mutual_elimination';
  started_at: Timestamp; finished_at: Timestamp; teams: Team[]; participants: Participant[];
}
export interface History { results: StoredResult[]; next_cursor: Id | null }
