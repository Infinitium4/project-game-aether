//! Account-owned cosmetics. All balance changes serialize on the player's row.
use std::{collections::BTreeSet, sync::OnceLock};

use serde::{Deserialize, Serialize};
use sqlx::{Postgres, Row, Transaction};
use uuid::Uuid;

use crate::{
    domain::WireError,
    persistence::{ParticipantResult, Store, StoredResult, database_error},
};

#[derive(Deserialize, Serialize)]
pub struct Catalog {
    pub season: String,
    pub currency: String,
    pub xp_per_tier: i64,
    pub tiers: Vec<Tier>,
    pub skins: Vec<Skin>,
}
#[derive(Deserialize, Serialize)]
pub struct Tier {
    pub tier: i16,
    pub coins: i64,
    pub skin_id: Option<String>,
}
#[derive(Deserialize, Serialize)]
pub struct Skin {
    pub id: String,
    pub name: String,
    pub description: String,
    pub rarity: String,
    pub color: String,
    pub accent: String,
    pub price: Option<i64>,
    pub shape: String,
}
pub fn catalog() -> &'static Catalog {
    static CATALOG: OnceLock<Catalog> = OnceLock::new();
    CATALOG.get_or_init(|| {
        serde_json::from_str(include_str!("../../contracts/cosmetics.json"))
            .expect("valid cosmetic catalog")
    })
}
#[derive(Serialize)]
pub struct Economy {
    pub coins: i64,
    pub xp: i64,
    pub equipped_skin: String,
    pub owned_skins: Vec<String>,
    pub claimed_tiers: Vec<i16>,
    pub catalog: &'static Catalog,
}
#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case", deny_unknown_fields)]
pub enum Action {
    Claim { tier: i16 },
    Buy { skin_id: String },
    Equip { skin_id: String },
}

pub(crate) async fn lock_player(
    tx: &mut Transaction<'_, Postgres>,
    user: Uuid,
) -> Result<(i64, i64), WireError> {
    sqlx::query("INSERT INTO player_economy(user_id) VALUES ($1) ON CONFLICT DO NOTHING")
        .bind(user)
        .execute(&mut **tx)
        .await
        .map_err(database_error)?;
    let row = sqlx::query("SELECT coins,xp FROM player_economy WHERE user_id=$1 FOR UPDATE")
        .bind(user)
        .fetch_one(&mut **tx)
        .await
        .map_err(database_error)?;
    Ok((row.get("coins"), row.get("xp")))
}

impl Store {
    pub async fn economy(&self, user: Uuid) -> Result<Economy, WireError> {
        // One transaction prevents a wallet/ownership mismatch while another tab buys a skin.
        let mut tx = self.pool.begin().await.map_err(database_error)?;
        let (coins, xp) = lock_player(&mut tx, user).await?;
        let equipped_skin =
            sqlx::query_scalar("SELECT equipped_skin FROM player_economy WHERE user_id=$1")
                .bind(user)
                .fetch_one(&mut *tx)
                .await
                .map_err(database_error)?;
        let mut owned_skins: Vec<String> =
            sqlx::query_scalar("SELECT skin_id FROM owned_skins WHERE user_id=$1 ORDER BY skin_id")
                .bind(user)
                .fetch_all(&mut *tx)
                .await
                .map_err(database_error)?;
        owned_skins.push("scout".into());
        let claimed_tiers =
            sqlx::query_scalar("SELECT tier FROM pass_claims WHERE user_id=$1 ORDER BY tier")
                .bind(user)
                .fetch_all(&mut *tx)
                .await
                .map_err(database_error)?;
        tx.commit().await.map_err(database_error)?;
        Ok(Economy {
            coins,
            xp,
            equipped_skin,
            owned_skins,
            claimed_tiers,
            catalog: catalog(),
        })
    }

    pub async fn economy_action(&self, user: Uuid, action: Action) -> Result<Economy, WireError> {
        let mut tx = self.pool.begin().await.map_err(database_error)?;
        let (coins, xp) = lock_player(&mut tx, user).await?;
        match action {
            Action::Claim { tier } => {
                let reward = catalog()
                    .tiers
                    .iter()
                    .find(|t| t.tier == tier)
                    .ok_or(WireError::new("invalid_request", "Unknown tier"))?;
                if xp < i64::from(tier - 1) * catalog().xp_per_tier {
                    return Err(WireError::new(
                        "tier_locked",
                        "Earn more XP to unlock this tier",
                    ));
                }
                let inserted = sqlx::query(
                    "INSERT INTO pass_claims(user_id,tier) VALUES ($1,$2) ON CONFLICT DO NOTHING",
                )
                .bind(user)
                .bind(tier)
                .execute(&mut *tx)
                .await
                .map_err(database_error)?
                .rows_affected();
                if inserted > 0 {
                    sqlx::query("UPDATE player_economy SET coins=coins+$2 WHERE user_id=$1")
                        .bind(user)
                        .bind(reward.coins)
                        .execute(&mut *tx)
                        .await
                        .map_err(database_error)?;
                    if let Some(skin) = &reward.skin_id {
                        grant(&mut tx, user, skin).await?;
                    }
                }
            }
            Action::Buy { skin_id } => {
                let price = catalog()
                    .skins
                    .iter()
                    .find(|s| s.id == skin_id)
                    .and_then(|s| s.price)
                    .ok_or(WireError::new("invalid_request", "Skin is not for sale"))?;
                if !owns(&mut tx, user, &skin_id).await? {
                    if coins < price {
                        return Err(WireError::new("insufficient_funds", "Not enough credits"));
                    }
                    sqlx::query("UPDATE player_economy SET coins=coins-$2 WHERE user_id=$1")
                        .bind(user)
                        .bind(price)
                        .execute(&mut *tx)
                        .await
                        .map_err(database_error)?;
                    grant(&mut tx, user, &skin_id).await?;
                }
            }
            Action::Equip { skin_id } => {
                if !catalog().skins.iter().any(|s| s.id == skin_id)
                    || !owns(&mut tx, user, &skin_id).await?
                {
                    return Err(WireError::new(
                        "skin_not_owned",
                        "Unlock this skin before equipping it",
                    ));
                }
                sqlx::query("UPDATE player_economy SET equipped_skin=$2 WHERE user_id=$1")
                    .bind(user)
                    .bind(skin_id)
                    .execute(&mut *tx)
                    .await
                    .map_err(database_error)?;
            }
        }
        tx.commit().await.map_err(database_error)?;
        self.economy(user).await
    }
}
async fn owns(
    tx: &mut Transaction<'_, Postgres>,
    user: Uuid,
    skin: &str,
) -> Result<bool, WireError> {
    if skin == "scout" {
        return Ok(true);
    }
    sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM owned_skins WHERE user_id=$1 AND skin_id=$2)")
        .bind(user)
        .bind(skin)
        .fetch_one(&mut **tx)
        .await
        .map_err(database_error)
}
async fn grant(
    tx: &mut Transaction<'_, Postgres>,
    user: Uuid,
    skin: &str,
) -> Result<(), WireError> {
    sqlx::query("INSERT INTO owned_skins(user_id,skin_id) VALUES ($1,$2) ON CONFLICT DO NOTHING")
        .bind(user)
        .bind(skin)
        .execute(&mut **tx)
        .await
        .map_err(database_error)?;
    Ok(())
}

fn earned(result: &StoredResult, player: &ParticipantResult) -> (i64, i64) {
    let accounts: BTreeSet<_> = result
        .participants
        .iter()
        .filter_map(|p| p.user_id)
        .collect();
    let teams: BTreeSet<_> = result
        .participants
        .iter()
        .filter(|p| p.user_id.is_some())
        .map(|p| p.team_id)
        .collect();
    if result
        .finished_at
        .signed_duration_since(result.started_at)
        .num_seconds()
        < 60
        || accounts.len() < 2
        || teams.len() < 2
        || player.kills == 0 && player.deaths == 0
    {
        return (0, 0);
    }
    let kills = i64::from(player.kills.min(10));
    let win = i64::from(result.winner_team_id == Some(player.team_id));
    (30 + kills * 3 + win * 20, 120 + kills * 20 + win * 80)
}

/// Called only inside the result insertion transaction, never from a client payload.
pub async fn award(
    tx: &mut Transaction<'_, Postgres>,
    result: &StoredResult,
) -> Result<(), WireError> {
    // Stable account ordering avoids deadlocks when two matches finish concurrently.
    let mut participants: Vec<_> = result
        .participants
        .iter()
        .filter(|p| p.user_id.is_some())
        .collect();
    participants.sort_by_key(|p| p.user_id);
    for player in participants {
        let (coins, xp) = earned(result, player);
        if coins == 0 && xp == 0 {
            continue;
        }
        let user = player.user_id.expect("account participant");
        lock_player(tx, user).await?;
        let day = result.finished_at.date_naive();
        let totals = sqlx::query("SELECT COALESCE(SUM(coins),0)::bigint AS coins,COALESCE(SUM(xp),0)::bigint AS xp FROM match_rewards WHERE user_id=$1 AND awarded_on=$2")
            .bind(user).bind(day).fetch_one(&mut **tx).await.map_err(database_error)?;
        let coins = coins.min((1000 - totals.get::<i64, _>("coins")).max(0));
        let xp = xp.min((6000 - totals.get::<i64, _>("xp")).max(0));
        let inserted = sqlx::query("INSERT INTO match_rewards(match_id,user_id,coins,xp,awarded_on) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING")
            .bind(result.match_id).bind(user).bind(coins).bind(xp).bind(day)
            .execute(&mut **tx).await.map_err(database_error)?.rows_affected();
        if inserted > 0 {
            sqlx::query("UPDATE player_economy SET coins=coins+$2,xp=xp+$3 WHERE user_id=$1")
                .bind(user)
                .bind(coins)
                .bind(xp)
                .execute(&mut **tx)
                .await
                .map_err(database_error)?;
        }
    }
    Ok(())
}
