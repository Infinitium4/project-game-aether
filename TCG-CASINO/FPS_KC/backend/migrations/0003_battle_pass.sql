CREATE TABLE player_economy (
    user_id uuid PRIMARY KEY REFERENCES accounts(user_id) ON DELETE CASCADE,
    coins bigint NOT NULL DEFAULT 150 CHECK (coins >= 0),
    xp bigint NOT NULL DEFAULT 0 CHECK (xp >= 0),
    equipped_skin text NOT NULL DEFAULT 'scout'
);
CREATE TABLE owned_skins (
    user_id uuid NOT NULL REFERENCES accounts(user_id) ON DELETE CASCADE,
    skin_id text NOT NULL,
    PRIMARY KEY (user_id, skin_id)
);
CREATE TABLE pass_claims (
    user_id uuid NOT NULL REFERENCES accounts(user_id) ON DELETE CASCADE,
    tier smallint NOT NULL CHECK (tier BETWEEN 1 AND 12),
    PRIMARY KEY (user_id, tier)
);
CREATE TABLE match_rewards (
    match_id uuid NOT NULL REFERENCES match_results(match_id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES accounts(user_id) ON DELETE CASCADE,
    coins bigint NOT NULL CHECK (coins >= 0),
    xp bigint NOT NULL CHECK (xp >= 0),
    awarded_on date NOT NULL,
    PRIMARY KEY (match_id, user_id)
);
CREATE INDEX match_rewards_daily ON match_rewards(user_id, awarded_on);
