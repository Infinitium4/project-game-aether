use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::{PgPool, Row, postgres::PgPoolOptions};
use uuid::Uuid;

use crate::{
    domain::WireError,
    game::{GameSnapshot, Mode},
};

pub static MIGRATIONS: sqlx::migrate::Migrator = sqlx::migrate!("./migrations");

#[derive(Clone)]
pub struct Store {
    pub pool: PgPool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Profile {
    pub is_admin: bool,
    pub user_id: Uuid,
    pub username: String,
    pub display_name: String,
    pub bio: String,
    pub avatar_color: String,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Clone, Debug)]
pub struct ParticipantIdentity {
    pub user_id: Option<Uuid>,
    pub display_name: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ParticipantResult {
    pub player_id: Uuid,
    pub user_id: Option<Uuid>,
    pub display_name: String,
    pub team_id: u8,
    pub kills: u16,
    pub deaths: u16,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct StoredResult {
    pub match_id: Uuid,
    pub mode: Mode,
    pub squad_size: u8,
    pub team_count: u8,
    pub winner_team_id: Option<u8>,
    pub reason: String,
    pub started_at: DateTime<Utc>,
    pub finished_at: DateTime<Utc>,
    pub teams: serde_json::Value,
    pub participants: Vec<ParticipantResult>,
}

impl StoredResult {
    pub fn from_game(
        match_id: Uuid,
        game: &GameSnapshot,
        identities: &std::collections::BTreeMap<Uuid, ParticipantIdentity>,
        started_at: DateTime<Utc>,
    ) -> Self {
        let result = game.result.expect("finished match has a result");
        Self {
            match_id,
            mode: game.settings.mode,
            squad_size: game.settings.squad_size,
            team_count: game.settings.team_count,
            winner_team_id: result.winner_team_id,
            reason: result.reason.into(),
            started_at,
            finished_at: Utc::now().max(started_at),
            teams: serde_json::to_value(&game.teams).expect("team serialization"),
            participants: game
                .roster
                .iter()
                .filter_map(|p| {
                    identities
                        .get(&p.player_id)
                        .map(|identity| ParticipantResult {
                            player_id: p.player_id,
                            user_id: identity.user_id,
                            display_name: identity.display_name.clone(),
                            team_id: p.team_id,
                            kills: p.kills,
                            deaths: p.deaths,
                        })
                })
                .collect(),
        }
    }
}

#[derive(Debug, Serialize)]
pub struct Stats {
    pub matches_played: i64,
    pub wins: i64,
    pub draws: i64,
    pub kills: i64,
    pub deaths: i64,
}

#[derive(Debug, Serialize)]
pub struct History {
    pub results: Vec<StoredResult>,
    pub next_cursor: Option<Uuid>,
}

pub fn database_error(error: sqlx::Error) -> WireError {
    // Error codes diagnose failures without logging SQL, credentials or profile text.
    tracing::error!(code = ?error.as_database_error().and_then(|e| e.code()), "database operation failed");
    WireError::new("database_unavailable", "Persistent storage is unavailable")
}

impl Store {
    pub async fn connect(url: &str) -> Result<Self, WireError> {
        let pool = PgPoolOptions::new()
            .max_connections(8)
            .acquire_timeout(std::time::Duration::from_secs(3))
            .after_connect(|connection, _| {
                Box::pin(async move {
                    sqlx::query("SET statement_timeout='5s'")
                        .execute(connection)
                        .await?;
                    Ok(())
                })
            })
            .connect(url)
            .await
            .map_err(database_error)?;
        Self::from_pool(pool).await
    }

    pub async fn from_pool(pool: PgPool) -> Result<Self, WireError> {
        MIGRATIONS
            .run(&pool)
            .await
            .map_err(|_| WireError::new("database_unavailable", "Database migration failed"))?;
        Ok(Self { pool })
    }

    pub async fn healthy(&self) -> bool {
        matches!(
            tokio::time::timeout(
                std::time::Duration::from_secs(3),
                sqlx::query("SELECT 1").execute(&self.pool)
            )
            .await,
            Ok(Ok(_))
        )
    }

    pub async fn profile(&self, id: Uuid) -> Result<Profile, WireError> {
        let row = sqlx::query("SELECT user_id, username, display_name, bio, avatar_color, created_at, updated_at,role FROM accounts WHERE user_id=$1 AND NOT disabled")
            .bind(id).fetch_optional(&self.pool).await.map_err(database_error)?
            .ok_or(WireError::new("unauthorized", "Session is invalid or expired"))?;
        Ok(Profile {
            is_admin: row.get::<String, _>("role") == "admin",
            user_id: row.get("user_id"),
            username: row.get("username"),
            display_name: row.get("display_name"),
            bio: row.get("bio"),
            avatar_color: row.get("avatar_color"),
            created_at: row.get("created_at"),
            updated_at: row.get("updated_at"),
        })
    }

    pub async fn save_result(&self, result: &StoredResult) -> Result<(), WireError> {
        let mut transaction = self.pool.begin().await.map_err(database_error)?;
        let inserted = sqlx::query("INSERT INTO match_results (match_id,mode,squad_size,team_count,winner_team_id,reason,started_at,finished_at,teams) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (match_id) DO NOTHING RETURNING match_id")
            .bind(result.match_id).bind(mode_name(result.mode)).bind(i16::from(result.squad_size)).bind(i16::from(result.team_count))
            .bind(result.winner_team_id.map(i16::from)).bind(&result.reason).bind(result.started_at).bind(result.finished_at).bind(&result.teams)
            .fetch_optional(&mut *transaction).await.map_err(database_error)?.is_some();
        if inserted {
            for player in &result.participants {
                sqlx::query("INSERT INTO match_participants (match_id,player_id,user_id,display_name,team_id,kills,deaths) VALUES ($1,$2,$3,$4,$5,$6,$7)")
                    .bind(result.match_id).bind(player.player_id).bind(player.user_id).bind(&player.display_name)
                    .bind(i16::from(player.team_id)).bind(i32::from(player.kills)).bind(i32::from(player.deaths))
                    .execute(&mut *transaction).await.map_err(database_error)?;
            }
            crate::economy::award(&mut transaction, result).await?;
        }
        transaction.commit().await.map_err(database_error)
    }

    pub async fn result_for(&self, id: Uuid, user: Uuid) -> Result<StoredResult, WireError> {
        let row = sqlx::query("SELECT r.* FROM match_results r WHERE match_id=$1 AND EXISTS (SELECT 1 FROM match_participants p WHERE p.match_id=r.match_id AND p.user_id=$2)")
            .bind(id).bind(user).fetch_optional(&self.pool).await.map_err(database_error)?
            .ok_or(WireError::new("not_found", "Result not found"))?;
        let rows = sqlx::query("SELECT player_id,user_id,display_name,team_id,kills,deaths FROM match_participants WHERE match_id=$1 ORDER BY team_id,player_id")
            .bind(id).fetch_all(&self.pool).await.map_err(database_error)?;
        let mode: String = row.get("mode");
        let mode: Mode = serde_json::from_value(serde_json::Value::String(mode))
            .map_err(|_| WireError::new("database_unavailable", "Invalid stored mode"))?;
        Ok(StoredResult {
            match_id: id,
            mode,
            squad_size: row.get::<i16, _>("squad_size") as u8,
            team_count: row.get::<i16, _>("team_count") as u8,
            winner_team_id: row.get::<Option<i16>, _>("winner_team_id").map(|n| n as u8),
            reason: row.get("reason"),
            started_at: row.get("started_at"),
            finished_at: row.get("finished_at"),
            teams: row.get("teams"),
            participants: rows
                .iter()
                .map(|p| ParticipantResult {
                    player_id: p.get("player_id"),
                    user_id: p.get("user_id"),
                    display_name: p.get("display_name"),
                    team_id: p.get::<i16, _>("team_id") as u8,
                    kills: p.get::<i32, _>("kills") as u16,
                    deaths: p.get::<i32, _>("deaths") as u16,
                })
                .collect(),
        })
    }

    pub async fn stats(&self, user: Uuid) -> Result<Stats, WireError> {
        let row = sqlx::query("SELECT COUNT(*) AS matches_played, COUNT(*) FILTER (WHERE r.winner_team_id=p.team_id) AS wins, COUNT(*) FILTER (WHERE r.winner_team_id IS NULL) AS draws, COALESCE(SUM(p.kills),0)::bigint AS kills, COALESCE(SUM(p.deaths),0)::bigint AS deaths FROM match_participants p JOIN match_results r USING(match_id) WHERE p.user_id=$1")
            .bind(user).fetch_one(&self.pool).await.map_err(database_error)?;
        Ok(Stats {
            matches_played: row.get("matches_played"),
            wins: row.get("wins"),
            draws: row.get("draws"),
            kills: row.get("kills"),
            deaths: row.get("deaths"),
        })
    }

    pub async fn history(
        &self,
        user: Uuid,
        limit: u8,
        before: Option<Uuid>,
    ) -> Result<History, WireError> {
        if !(1..=100).contains(&limit) {
            return Err(WireError::new(
                "invalid_request",
                "limit must be in 1..=100",
            ));
        }
        let cursor: Option<DateTime<Utc>> = if let Some(id) = before {
            Some(self.result_for(id, user).await?.finished_at)
        } else {
            None
        };
        let ids: Vec<Uuid> = sqlx::query_scalar("SELECT r.match_id FROM match_results r JOIN match_participants p USING(match_id) WHERE p.user_id=$1 AND ($2::timestamptz IS NULL OR (r.finished_at,r.match_id)<($2,$3)) ORDER BY r.finished_at DESC,r.match_id DESC LIMIT $4")
            .bind(user).bind(cursor).bind(before).bind(i64::from(limit) + 1).fetch_all(&self.pool).await.map_err(database_error)?;
        let has_more = ids.len() > usize::from(limit);
        let mut results = Vec::with_capacity(usize::from(limit));
        for id in ids.into_iter().take(usize::from(limit)) {
            results.push(self.result_for(id, user).await?);
        }
        let next_cursor = if has_more {
            results.last().map(|r| r.match_id)
        } else {
            None
        };
        Ok(History {
            results,
            next_cursor,
        })
    }
}

pub fn mode_name(mode: Mode) -> &'static str {
    match mode {
        Mode::CaptureTheFlag => "capture_the_flag",
        Mode::RedVsBlue => "red_vs_blue",
        Mode::Deathmatch => "deathmatch",
        Mode::BattleRoyale => "battle_royale",
    }
}
