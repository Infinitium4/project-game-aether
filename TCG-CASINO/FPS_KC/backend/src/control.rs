//! Account-backed administration. Every request rechecks the stored role; no client flag grants access.
use axum::{
    Json, Router,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    routing::{get, post},
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::{Postgres, Row, Transaction};
use uuid::Uuid;

use crate::{
    accounts_api::authorize,
    api::ApiError,
    auth::{self, AccountSession, Auth},
    domain::{WireError, validate_name},
    economy,
    game::{CreateGame, PracticeAction},
    lobby::AppState,
    persistence::{Profile, Store, database_error},
};

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/v2/control/overview", get(overview))
        .route(
            "/api/v2/control/accounts",
            get(accounts).post(create_account),
        )
        .route("/api/v2/control/accounts/{user_id}", post(update_account))
        .route("/api/v2/control/audit", get(audit))
        .route("/api/v2/control/rooms", get(rooms))
        .route("/api/v2/control/rooms/{match_id}/close", post(close_room))
        .route("/api/v2/control/practice", post(practice))
        .route("/api/v2/control/practice/{match_id}", post(practice_action))
}

pub async fn operator(
    state: &AppState,
    headers: &HeaderMap,
) -> Result<(Auth, AccountSession), ApiError> {
    let (auth, session) = authorize(state, headers).await?;
    auth.store().require_admin(session.user_id).await?;
    Ok((auth, session))
}

impl Store {
    pub async fn require_admin(&self, user: Uuid) -> Result<(), WireError> {
        let allowed:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM accounts WHERE user_id=$1 AND role='admin' AND NOT disabled)")
            .bind(user).fetch_one(&self.pool).await.map_err(database_error)?;
        if allowed {
            Ok(())
        } else {
            Err(WireError::new(
                "admin_required",
                "Administrator privileges are required",
            ))
        }
    }
}

async fn control_lock(tx: &mut Transaction<'_, Postgres>, actor: Uuid) -> Result<(), WireError> {
    // Serialize role/status changes, including the last-active-admin invariant.
    sqlx::query("SELECT pg_advisory_xact_lock(7318451)")
        .execute(&mut **tx)
        .await
        .map_err(database_error)?;
    let allowed: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM accounts WHERE user_id=$1 AND role='admin' AND NOT disabled)",
    )
    .bind(actor)
    .fetch_one(&mut **tx)
    .await
    .map_err(database_error)?;
    if !allowed {
        return Err(WireError::new(
            "admin_required",
            "Administrator privileges are required",
        ));
    }
    Ok(())
}
fn reason(value: &str) -> Result<(), WireError> {
    if !(3..=160).contains(&value.chars().count()) || value.chars().any(char::is_control) {
        return Err(WireError::new(
            "invalid_request",
            "An audit reason of 3..160 characters is required",
        ));
    }
    Ok(())
}
async fn record(
    tx: &mut Transaction<'_, Postgres>,
    op: Uuid,
    actor: Uuid,
    target: Option<Uuid>,
    action: &str,
    details: &Value,
    why: &str,
) -> Result<bool, WireError> {
    reason(why)?;
    if let Some(row) = sqlx::query(
        "SELECT actor_id,target_id,action,details,reason FROM admin_audit WHERE operation_id=$1",
    )
    .bind(op)
    .fetch_optional(&mut **tx)
    .await
    .map_err(database_error)?
    {
        if row.get::<Option<Uuid>, _>("actor_id") != Some(actor)
            || row.get::<Option<Uuid>, _>("target_id") != target
            || row.get::<String, _>("action") != action
            || row.get::<Value, _>("details") != *details
            || row.get::<String, _>("reason") != why
        {
            return Err(WireError::new(
                "invalid_request",
                "Operation identifier was already used",
            ));
        }
        return Ok(false);
    }
    sqlx::query("INSERT INTO admin_audit(operation_id,actor_id,target_id,action,details,reason) VALUES ($1,$2,$3,$4,$5,$6)")
        .bind(op).bind(actor).bind(target).bind(action).bind(details).bind(why).execute(&mut **tx).await.map_err(database_error)?;
    Ok(true)
}

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Role {
    User,
    Admin,
}
impl Role {
    fn name(self) -> &'static str {
        match self {
            Self::User => "user",
            Self::Admin => "admin",
        }
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Search {
    #[serde(default)]
    q: String,
    #[serde(default)]
    offset: i64,
}
async fn accounts(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(search): Query<Search>,
) -> Result<Json<Value>, ApiError> {
    let (auth, _) = operator(&state, &headers).await?;
    if search.q.chars().count() > 40 || search.offset < 0 || search.offset > 100_000 {
        return Err(WireError::new("invalid_request", "Invalid search").into());
    }
    let pattern = format!("%{}%", search.q.to_ascii_lowercase());
    let rows=sqlx::query("SELECT a.user_id,a.username,a.display_name,a.role,a.disabled,a.created_at,COALESCE(e.coins,150) AS coins,COALESCE(e.xp,0) AS xp,COALESCE(e.equipped_skin,'scout') AS equipped_skin,(SELECT COUNT(*) FROM sessions s WHERE s.user_id=a.user_id AND s.revoked_at IS NULL AND s.expires_at>now()) AS sessions,(SELECT COUNT(*) FROM match_participants p WHERE p.user_id=a.user_id) AS matches FROM accounts a LEFT JOIN player_economy e USING(user_id) WHERE a.username LIKE $1 OR lower(a.display_name) LIKE $1 ORDER BY a.created_at DESC,a.user_id LIMIT 50 OFFSET $2")
        .bind(&pattern).bind(search.offset).fetch_all(&auth.store().pool).await.map_err(database_error)?;
    let total: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM accounts WHERE username LIKE $1 OR lower(display_name) LIKE $1",
    )
    .bind(pattern)
    .fetch_one(&auth.store().pool)
    .await
    .map_err(database_error)?;
    Ok(Json(
        json!({"total":total,"accounts":rows.into_iter().map(|r|json!({"user_id":r.get::<Uuid,_>("user_id"),"username":r.get::<String,_>("username"),"display_name":r.get::<String,_>("display_name"),"role":r.get::<String,_>("role"),"disabled":r.get::<bool,_>("disabled"),"created_at":r.get::<chrono::DateTime<chrono::Utc>,_>("created_at"),"coins":r.get::<i64,_>("coins"),"xp":r.get::<i64,_>("xp"),"equipped_skin":r.get::<String,_>("equipped_skin"),"active_sessions":r.get::<i64,_>("sessions"),"matches":r.get::<i64,_>("matches")})).collect::<Vec<_>>()}),
    ))
}
async fn overview(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Value>, ApiError> {
    let (auth, _) = operator(&state, &headers).await?;
    let mut overview = auth.admin_overview().await?;
    overview["live_matches"] = json!(state.list_games().len());
    overview["practice_matches"] =
        json!(state.control_games().iter().filter(|r| r.practice).count());
    overview["database_ready"] = json!(auth.store().healthy().await);
    overview["tick_hz"] = json!(state.config().tick_hz);
    overview["snapshot_hz"] = json!(state.config().snapshot_hz);
    overview["connection_limit"] = json!(state.config().max_connections);
    overview["active_connections"] =
        json!(state.config().max_connections - state.connections().available_permits());
    overview["catalog"] = json!(economy::catalog());
    Ok(Json(overview))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct NewAccount {
    pub operation_id: Uuid,
    pub username: String,
    pub display_name: String,
    pub password: String,
    pub role: Role,
    pub reason: String,
}

impl Auth {
    /// Console-only provisioning; no HTTP route exposes this method.
    pub async fn bootstrap_admin(
        &self,
        name: &str,
        password: String,
    ) -> Result<Profile, WireError> {
        let name = auth::username(name)?;
        auth::password(&password, true)?;
        let hash = self.hash(password).await?;
        let id = Uuid::new_v4();
        let mut tx = self.store().pool.begin().await.map_err(database_error)?;
        sqlx::query("SELECT pg_advisory_xact_lock(7318451)")
            .execute(&mut *tx)
            .await
            .map_err(database_error)?;
        sqlx::query("INSERT INTO accounts(user_id,username,display_name,password_hash,role) VALUES($1,$2,$2,$3,'admin')")
            .bind(id).bind(&name).bind(hash).execute(&mut *tx).await.map_err(|e|if e.as_database_error().is_some_and(|e|e.is_unique_violation()) {WireError::new("username_taken","Username is unavailable")} else {database_error(e)})?;
        record(
            &mut tx,
            Uuid::new_v4(),
            id,
            Some(id),
            "bootstrap_admin",
            &json!({"username":name}),
            "Création administrateur depuis la console",
        )
        .await?;
        tx.commit().await.map_err(database_error)?;
        self.store().profile(id).await
    }

    pub async fn control_create(
        &self,
        actor: Uuid,
        request: NewAccount,
    ) -> Result<Profile, WireError> {
        let username = auth::username(&request.username)?;
        auth::password(&request.password, true)?;
        validate_name(&request.display_name, 24)?;
        reason(&request.reason)?;
        let hash = self.hash(request.password).await?;
        let mut tx = self.store().pool.begin().await.map_err(database_error)?;
        control_lock(&mut tx, actor).await?;
        let details =
            json!({"username":username,"display_name":request.display_name,"role":request.role});
        let exists: bool =
            sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM admin_audit WHERE operation_id=$1)")
                .bind(request.operation_id)
                .fetch_one(&mut *tx)
                .await
                .map_err(database_error)?;
        if !exists {
            sqlx::query("INSERT INTO accounts(user_id,username,display_name,password_hash,role) VALUES($1,$2,$3,$4,$5)")
                .bind(request.operation_id).bind(&username).bind(&request.display_name).bind(hash).bind(request.role.name()).execute(&mut *tx).await.map_err(|e|if e.as_database_error().is_some_and(|e|e.is_unique_violation()) { WireError::new("username_taken","Username is unavailable") } else {database_error(e)})?;
        }
        record(
            &mut tx,
            request.operation_id,
            actor,
            Some(request.operation_id),
            "create_account",
            &details,
            &request.reason,
        )
        .await?;
        tx.commit().await.map_err(database_error)?;
        self.store().profile(request.operation_id).await
    }
}
async fn create_account(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<NewAccount>,
) -> Result<Json<Profile>, ApiError> {
    let (auth, session) = operator(&state, &headers).await?;
    Ok(Json(auth.control_create(session.user_id, request).await?))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AccountChange {
    pub operation_id: Uuid,
    pub reason: String,
    pub role: Option<Role>,
    pub disabled: Option<bool>,
    pub display_name: Option<String>,
    pub password: Option<String>,
    #[serde(default)]
    pub credits_delta: i64,
    #[serde(default)]
    pub xp_delta: i64,
    pub grant_skin: Option<String>,
    #[serde(default)]
    pub revoke_sessions: bool,
}
impl Auth {
    pub async fn control_change(
        &self,
        actor: Uuid,
        target: Uuid,
        request: AccountChange,
    ) -> Result<(), WireError> {
        reason(&request.reason)?;
        if !(-10_000..=10_000).contains(&request.credits_delta)
            || !(-6_000..=6_000).contains(&request.xp_delta)
        {
            return Err(WireError::new(
                "invalid_request",
                "Credit/XP adjustment is outside the permitted range",
            ));
        }
        if let Some(name) = &request.display_name {
            validate_name(name, 24)?;
        }
        if request
            .grant_skin
            .as_ref()
            .is_some_and(|id| !economy::catalog().skins.iter().any(|s| s.id == *id))
        {
            return Err(WireError::new("invalid_request", "Unknown cosmetic"));
        }
        let hash = if let Some(password) = &request.password {
            auth::password(password, true)?;
            Some(self.hash(password.clone()).await?)
        } else {
            None
        };
        let mut tx = self.store().pool.begin().await.map_err(database_error)?;
        control_lock(&mut tx, actor).await?;
        let row = sqlx::query("SELECT role,disabled FROM accounts WHERE user_id=$1 FOR UPDATE")
            .bind(target)
            .fetch_optional(&mut *tx)
            .await
            .map_err(database_error)?
            .ok_or(WireError::new("not_found", "Account not found"))?;
        let old_role: String = row.get("role");
        let old_disabled: bool = row.get("disabled");
        let next_role = request
            .role
            .map_or_else(|| old_role.clone(), |role| role.name().to_owned());
        let disabled = request.disabled.unwrap_or(old_disabled);
        if target == actor && (next_role != "admin" || disabled) {
            return Err(WireError::new(
                "admin_self_lockout",
                "You cannot remove your own access",
            ));
        }
        if old_role == "admin" && !old_disabled && (next_role != "admin" || disabled) {
            let count: i64 = sqlx::query_scalar(
                "SELECT COUNT(*) FROM accounts WHERE role='admin' AND NOT disabled",
            )
            .fetch_one(&mut *tx)
            .await
            .map_err(database_error)?;
            if count <= 1 {
                return Err(WireError::new(
                    "last_admin",
                    "The last active administrator must remain available",
                ));
            }
        }
        let details = json!({"role":request.role,"disabled":request.disabled,"display_name":request.display_name,"password_reset":hash.is_some(),"credits_delta":request.credits_delta,"xp_delta":request.xp_delta,"grant_skin":request.grant_skin,"revoke_sessions":request.revoke_sessions});
        if !record(
            &mut tx,
            request.operation_id,
            actor,
            Some(target),
            "update_account",
            &details,
            &request.reason,
        )
        .await?
        {
            return Ok(());
        }
        sqlx::query("UPDATE accounts SET role=$2,disabled=$3,display_name=COALESCE($4,display_name),password_hash=COALESCE($5,password_hash),updated_at=now() WHERE user_id=$1")
            .bind(target).bind(&next_role).bind(disabled).bind(request.display_name).bind(hash.as_ref()).execute(&mut *tx).await.map_err(database_error)?;
        if request.credits_delta != 0 || request.xp_delta != 0 || request.grant_skin.is_some() {
            let (coins, xp) = economy::lock_player(&mut tx, target).await?;
            if coins + request.credits_delta < 0 || xp + request.xp_delta < 0 {
                return Err(WireError::new(
                    "insufficient_funds",
                    "Balance or XP cannot be negative",
                ));
            }
            sqlx::query("UPDATE player_economy SET coins=coins+$2,xp=xp+$3 WHERE user_id=$1")
                .bind(target)
                .bind(request.credits_delta)
                .bind(request.xp_delta)
                .execute(&mut *tx)
                .await
                .map_err(database_error)?;
            if let Some(skin) = request.grant_skin {
                sqlx::query(
                    "INSERT INTO owned_skins(user_id,skin_id) VALUES($1,$2) ON CONFLICT DO NOTHING",
                )
                .bind(target)
                .bind(skin)
                .execute(&mut *tx)
                .await
                .map_err(database_error)?;
            }
        }
        let revoked: Vec<Uuid> = if request.revoke_sessions
            || disabled
            || next_role != old_role
            || hash.is_some()
        {
            sqlx::query_scalar("UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL RETURNING session_id").bind(target).fetch_all(&mut *tx).await.map_err(database_error)?
        } else {
            Vec::new()
        };
        tx.commit().await.map_err(database_error)?;
        self.signal_revoked(&revoked);
        Ok(())
    }
}
async fn update_account(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(target): Path<Uuid>,
    Json(request): Json<AccountChange>,
) -> Result<StatusCode, ApiError> {
    let (auth, session) = operator(&state, &headers).await?;
    auth.control_change(session.user_id, target, request)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}
async fn audit(State(state): State<AppState>, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    let (auth, _) = operator(&state, &headers).await?;
    let rows=sqlx::query("SELECT l.operation_id,l.action,l.details,l.reason,l.created_at,a.username AS actor,t.username AS target FROM admin_audit l LEFT JOIN accounts a ON a.user_id=l.actor_id LEFT JOIN accounts t ON t.user_id=l.target_id ORDER BY l.created_at DESC,l.operation_id DESC LIMIT 100")
        .fetch_all(&auth.store().pool).await.map_err(database_error)?;
    Ok(Json(
        json!({"events":rows.into_iter().map(|r|json!({"operation_id":r.get::<Uuid,_>("operation_id"),"action":r.get::<String,_>("action"),"details":r.get::<Value,_>("details"),"reason":r.get::<String,_>("reason"),"created_at":r.get::<chrono::DateTime<chrono::Utc>,_>("created_at"),"actor":r.get::<Option<String>,_>("actor"),"target":r.get::<Option<String>,_>("target")})).collect::<Vec<_>>()}),
    ))
}
async fn rooms(State(state): State<AppState>, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    operator(&state, &headers).await?;
    Ok(Json(json!({"rooms":state.control_games()})))
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Operation {
    operation_id: Uuid,
    reason: String,
}
async fn close_room(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(request): Json<Operation>,
) -> Result<StatusCode, ApiError> {
    let (auth, session) = operator(&state, &headers).await?;
    let mut tx = auth.store().pool.begin().await.map_err(database_error)?;
    control_lock(&mut tx, session.user_id).await?;
    let fresh = record(
        &mut tx,
        request.operation_id,
        session.user_id,
        None,
        "close_room",
        &json!({"match_id":id}),
        &request.reason,
    )
    .await?;
    if fresh {
        state.close_game(id)?;
    }
    tx.commit().await.map_err(database_error)?;
    Ok(StatusCode::NO_CONTENT)
}
async fn practice(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<CreateGame>,
) -> Result<Json<crate::game::MatchInfoV2>, ApiError> {
    let (auth, session) = operator(&state, &headers).await?;
    let room = state.create_practice(request, session.user_id)?;
    let mut tx = auth.store().pool.begin().await.map_err(database_error)?;
    let result = async {
        control_lock(&mut tx, session.user_id).await?;
        record(
            &mut tx,
            Uuid::new_v4(),
            session.user_id,
            None,
            "create_practice",
            &json!({"match_id":room.base.match_id,"map_id":room.map_id,"mode":room.settings.mode}),
            "Création d’un test privé",
        )
        .await?;
        tx.commit().await.map_err(database_error)
    }
    .await;
    if let Err(error) = result {
        let _ = state.close_game(room.base.match_id);
        return Err(error.into());
    }
    Ok(Json(room))
}
async fn practice_action(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(request): Json<PracticeAction>,
) -> Result<StatusCode, ApiError> {
    let (_, session) = operator(&state, &headers).await?;
    state.practice_action(id, session.user_id, request)?;
    Ok(StatusCode::NO_CONTENT)
}
