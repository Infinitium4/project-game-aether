CREATE TABLE accounts (
    user_id uuid PRIMARY KEY,
    username text NOT NULL UNIQUE CHECK (username ~ '^[a-z0-9_]{3,24}$'),
    password_hash text NOT NULL,
    display_name text NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 24),
    bio text NOT NULL DEFAULT '' CHECK (char_length(bio) <= 160),
    avatar_color text NOT NULL DEFAULT '#4f8cff' CHECK (avatar_color ~ '^#[0-9a-fA-F]{6}$'),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
    session_id uuid PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES accounts(user_id) ON DELETE CASCADE,
    token_hash bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    revoked_at timestamptz
);
CREATE INDEX sessions_user_id ON sessions(user_id);
CREATE INDEX sessions_expiry ON sessions(expires_at);

CREATE TABLE ws_tickets (
    token_hash bytea PRIMARY KEY CHECK (octet_length(token_hash) = 32),
    session_id uuid NOT NULL REFERENCES sessions(session_id) ON DELETE CASCADE,
    expires_at timestamptz NOT NULL
);
CREATE INDEX ws_tickets_expiry ON ws_tickets(expires_at);

CREATE TABLE match_results (
    match_id uuid PRIMARY KEY,
    mode text NOT NULL CHECK (mode IN ('capture_the_flag', 'red_vs_blue', 'deathmatch', 'battle_royale')),
    squad_size smallint NOT NULL CHECK (squad_size BETWEEN 1 AND 3),
    team_count smallint NOT NULL CHECK (team_count BETWEEN 2 AND 8),
    winner_team_id smallint CHECK (winner_team_id BETWEEN 1 AND team_count),
    reason text NOT NULL CHECK (reason IN ('score_limit', 'time_limit', 'forfeit', 'last_team_standing', 'mutual_elimination')),
    started_at timestamptz NOT NULL,
    finished_at timestamptz NOT NULL CHECK (finished_at >= started_at),
    teams jsonb NOT NULL CHECK (jsonb_typeof(teams) = 'array')
);
CREATE INDEX match_results_history ON match_results(finished_at DESC, match_id DESC);

CREATE TABLE match_participants (
    match_id uuid NOT NULL REFERENCES match_results(match_id) ON DELETE CASCADE,
    player_id uuid NOT NULL,
    user_id uuid REFERENCES accounts(user_id) ON DELETE SET NULL,
    display_name text NOT NULL,
    team_id smallint NOT NULL CHECK (team_id BETWEEN 1 AND 8),
    kills integer NOT NULL CHECK (kills >= 0),
    deaths integer NOT NULL CHECK (deaths >= 0),
    PRIMARY KEY (match_id, player_id),
    UNIQUE (match_id, user_id)
);
CREATE INDEX match_participants_user ON match_participants(user_id, match_id);
