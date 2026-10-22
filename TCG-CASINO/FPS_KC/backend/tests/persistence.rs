//! Run explicitly against an isolated PostgreSQL database named *_test.
use std::{str::FromStr, time::Duration};

use axum::{
    Router,
    body::{Body, to_bytes},
    http::{Request, StatusCode},
};
use fps_backend::{
    AppState, Config,
    auth::{Auth, Login, Register, token_hash},
    game::{CreateGame, Mode},
    persistence::{ParticipantResult, Store, StoredResult},
    router,
};
use futures_util::{SinkExt, StreamExt};
use serde_json::{Value, json};
use sqlx::{
    PgPool,
    postgres::{PgConnectOptions, PgPoolOptions},
};
use tokio::{
    net::{TcpListener, TcpStream},
    time::timeout,
};
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream, connect_async, tungstenite::Message};
use tower::ServiceExt;
use uuid::Uuid;

const PASSWORD: &str = "An isolated test password 42";

struct Database {
    admin: PgPool,
    schema: String,
    store: Store,
}
impl Database {
    async fn new() -> Self {
        let url = std::env::var("TEST_DATABASE_URL")
            .expect("Set TEST_DATABASE_URL; secrets must not be committed");
        let options = PgConnectOptions::from_str(&url).expect("valid test connection options");
        assert!(
            options
                .get_database()
                .is_some_and(|name| name.ends_with("_test")),
            "Refusing writes outside a database named *_test"
        );
        let admin = PgPoolOptions::new()
            .max_connections(1)
            .connect_with(options.clone())
            .await
            .expect("test database connection");
        let schema = format!("fps_test_{}", Uuid::new_v4().simple());
        // Identifiers are generated internally from a UUID, never from caller input.
        sqlx::query(sqlx::AssertSqlSafe(format!("CREATE SCHEMA {schema}")))
            .execute(&admin)
            .await
            .unwrap();
        let path = schema.clone();
        let pool = PgPoolOptions::new()
            .max_connections(8)
            .after_connect(move |connection, _| {
                let path = path.clone();
                Box::pin(async move {
                    sqlx::query("SELECT set_config('search_path',$1,false)")
                        .bind(path)
                        .execute(connection)
                        .await?;
                    Ok(())
                })
            })
            .connect_with(options)
            .await
            .unwrap();
        let store = Store::from_pool(pool).await.unwrap();
        Self {
            admin,
            schema,
            store,
        }
    }
    async fn state(&self, required: bool) -> AppState {
        AppState::with_auth(
            Config {
                tick_hz: 10,
                snapshot_hz: 10,
                require_auth_for_v2: required,
                auth_allow_insecure_http: true,
                ..Config::default()
            },
            Auth::new(self.store.clone()).await.unwrap(),
        )
        .unwrap()
    }
    async fn clean(self) {
        self.store.pool.close().await;
        assert!(self.schema.starts_with("fps_test_"));
        assert!(
            self.schema
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_')
        );
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "DROP SCHEMA {} CASCADE",
            self.schema
        )))
        .execute(&self.admin)
        .await
        .unwrap();
        self.admin.close().await;
    }
}

async fn http(
    app: &Router,
    method: &str,
    path: &str,
    token: Option<&str>,
    body: Value,
) -> (StatusCode, Value) {
    let mut request = Request::builder()
        .method(method)
        .uri(path)
        .header("content-type", "application/json");
    if let Some(token) = token {
        request = request.header("authorization", format!("Bearer {token}"));
    }
    let response = app
        .clone()
        .oneshot(request.body(Body::from(body.to_string())).unwrap())
        .await
        .unwrap();
    let status = response.status();
    if path.starts_with("/api/v2/auth/")
        || path.starts_with("/api/v2/profile")
        || path.starts_with("/api/v2/results/")
    {
        assert_eq!(response.headers()["cache-control"], "no-store");
    }
    let bytes = to_bytes(response.into_body(), 256 * 1024).await.unwrap();
    (
        status,
        if bytes.is_empty() {
            Value::Null
        } else {
            serde_json::from_slice(&bytes).unwrap()
        },
    )
}

fn with_captcha(state: &AppState, mut body: Value) -> Value {
    let challenge = state.auth().unwrap().issue_captcha().unwrap();
    body["captcha_id"] = json!(challenge.id);
    body["captcha_answer"] = json!(challenge.answer);
    body
}

async fn account(auth: &Auth, name: &str) -> fps_backend::auth::SessionResponse {
    auth.register(Register {
        username: name.into(),
        password: PASSWORD.into(),
        display_name: Some(name.into()),
    })
    .await
    .unwrap()
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL pointing to *_test"]
async fn accounts_profiles_password_changes_and_expiry_survive_recreation() {
    let db = Database::new().await;
    let state = db.state(true).await;
    let app = router(state.clone());
    let (status, registration) = http(
        &app,
        "POST",
        "/api/v2/auth/register",
        None,
        with_captcha(&state, json!({"username":"Player_42","password":PASSWORD})),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(registration["profile"]["username"], "player_42");
    let token = registration["access_token"].as_str().unwrap();
    let id: Uuid = registration["profile"]["user_id"]
        .as_str()
        .unwrap()
        .parse()
        .unwrap();
    let stored: String = sqlx::query_scalar("SELECT password_hash FROM accounts WHERE user_id=$1")
        .bind(id)
        .fetch_one(&db.store.pool)
        .await
        .unwrap();
    assert!(stored.starts_with("$argon2id$v=19$m=19456,t=2,p=1$"));
    assert!(!registration.to_string().contains("password"));
    let stored_token: Vec<u8> =
        sqlx::query_scalar("SELECT token_hash FROM sessions WHERE user_id=$1")
            .bind(id)
            .fetch_one(&db.store.pool)
            .await
            .unwrap();
    assert_eq!(stored_token, token_hash(token).unwrap());
    assert_eq!(
        http(
            &app,
            "POST",
            "/api/v2/auth/register",
            None,
            with_captcha(&state, json!({"username":"PLAYER_42","password":PASSWORD}))
        )
        .await
        .0,
        StatusCode::CONFLICT
    );
    assert_eq!(
        http(
            &app,
            "POST",
            "/api/v2/auth/login",
            None,
            json!({"username":"player_42","password":"wrong"})
        )
        .await
        .0,
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(
        http(&app, "GET", "/api/v2/profile", None, Value::Null)
            .await
            .0,
        StatusCode::UNAUTHORIZED
    );
    let patch =
        json!({"display_name":"Persistent player","bio":"Ready to play","avatar_color":"#12abCD"});
    assert_eq!(
        http(&app, "PATCH", "/api/v2/profile", Some(token), patch)
            .await
            .1["bio"],
        "Ready to play"
    );
    for invalid in [
        json!({"wins":99}),
        json!({}),
        json!({"avatar_color":"red"}),
        json!({"bio":"control\n"}),
    ] {
        assert_eq!(
            http(&app, "PATCH", "/api/v2/profile", Some(token), invalid)
                .await
                .0,
            StatusCode::BAD_REQUEST
        );
    }
    let second = state
        .auth()
        .unwrap()
        .login(Login {
            username: "player_42".into(),
            password: PASSWORD.into(),
        })
        .await
        .unwrap();
    assert_eq!(
        http(
            &app,
            "POST",
            "/api/v2/auth/password",
            Some(token),
            json!({"current_password":PASSWORD,"new_password":"A replacement password 123"})
        )
        .await
        .0,
        StatusCode::NO_CONTENT
    );
    for invalid in [token, second.access_token.as_str()] {
        assert_eq!(
            http(&app, "GET", "/api/v2/profile", Some(invalid), Value::Null)
                .await
                .0,
            StatusCode::UNAUTHORIZED
        );
    }
    assert_eq!(
        http(
            &app,
            "POST",
            "/api/v2/auth/login",
            None,
            json!({"username":"player_42","password":PASSWORD})
        )
        .await
        .0,
        StatusCode::UNAUTHORIZED
    );
    state.shutdown().await;
    drop(app);
    drop(state);
    let restarted = db.state(true).await;
    let logged = restarted
        .auth()
        .unwrap()
        .login(Login {
            username: "PLAYER_42".into(),
            password: "A replacement password 123".into(),
        })
        .await
        .unwrap();
    assert_eq!(logged.profile.user_id, id);
    assert_eq!(logged.profile.bio, "Ready to play");
    sqlx::query("UPDATE sessions SET expires_at=now()-interval '1 second' WHERE token_hash=$1")
        .bind(token_hash(&logged.access_token).unwrap())
        .execute(&db.store.pool)
        .await
        .unwrap();
    assert!(
        restarted
            .auth()
            .unwrap()
            .session(&logged.access_token)
            .await
            .is_err()
    );
    restarted.shutdown().await;
    db.clean().await;
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL pointing to *_test"]
async fn tickets_are_atomic_bounded_single_use_and_revoked_with_sessions() {
    let db = Database::new().await;
    let state = db.state(true).await;
    let auth = state.auth().unwrap();
    let registered = account(auth, "tickets").await;
    let session = auth.session(&registered.access_token).await.unwrap();
    let issued = futures_util::future::join_all((0..8).map(|_| auth.ticket(&session))).await;
    assert_eq!(issued.iter().filter(|r| r.is_ok()).count(), 4);
    for error in issued.iter().filter_map(|r| r.as_ref().err()) {
        assert_eq!(error.code, "rate_limited");
    }
    let ticket = issued.into_iter().find_map(Result::ok).unwrap();
    let (a, b) = tokio::join!(
        auth.consume_ticket(&ticket.ticket),
        auth.consume_ticket(&ticket.ticket)
    );
    assert_ne!(a.is_ok(), b.is_ok());
    let identity = a.or(b).unwrap();
    let expired = auth.ticket(&session).await.unwrap();
    sqlx::query("UPDATE ws_tickets SET expires_at=now()-interval '1 second' WHERE token_hash=$1")
        .bind(token_hash(&expired.ticket).unwrap())
        .execute(&db.store.pool)
        .await
        .unwrap();
    assert_eq!(
        auth.consume_ticket(&expired.ticket)
            .await
            .err()
            .unwrap()
            .code,
        "unauthorized"
    );
    let remaining = auth.ticket(&session).await.unwrap();
    auth.logout(&session, true).await.unwrap();
    assert!(*identity.revoked.borrow());
    assert!(auth.consume_ticket(&remaining.ticket).await.is_err());
    assert!(auth.ticket(&session).await.is_err());
    state.shutdown().await;
    db.clean().await;
}

fn fixture(user: Uuid) -> StoredResult {
    let player = Uuid::new_v4();
    let finished_at = chrono::Utc::now();
    StoredResult {
        match_id: Uuid::new_v4(),
        mode: Mode::Deathmatch,
        squad_size: 1,
        team_count: 2,
        winner_team_id: Some(1),
        reason: "score_limit".into(),
        started_at: finished_at - chrono::Duration::seconds(60),
        finished_at,
        teams: json!([{"team_id":1,"color":"red","score":15,"player_ids":[player],"alive_count":1},{"team_id":2,"color":"blue","score":1,"player_ids":[],"alive_count":0}]),
        participants: vec![ParticipantResult {
            player_id: player,
            user_id: Some(user),
            display_name: "Player".into(),
            team_id: 1,
            kills: 15,
            deaths: 1,
        }],
    }
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL pointing to *_test"]
async fn cosmetic_purchases_claims_and_equipment_are_atomic_and_private() {
    use fps_backend::economy::Action;
    let db = Database::new().await;
    let state = db.state(true).await;
    let auth = state.auth().unwrap();
    let one = account(auth, "cosmetic_one").await;
    let two = account(auth, "cosmetic_two").await;
    let user = one.profile.user_id;
    let app = router(state.clone());
    let path = "/api/v2/profile/economy";
    assert_eq!(
        http(&app, "GET", path, None, Value::Null).await.0,
        StatusCode::UNAUTHORIZED
    );
    let start = db.store.economy(user).await.unwrap();
    assert_eq!(
        (start.coins, start.xp, start.equipped_skin.as_str()),
        (150, 0, "scout")
    );
    assert_eq!(
        db.store
            .economy_action(
                user,
                Action::Equip {
                    skin_id: "solar".into()
                }
            )
            .await
            .err()
            .unwrap()
            .code,
        "skin_not_owned"
    );
    assert_eq!(
        db.store
            .economy_action(user, Action::Claim { tier: 12 })
            .await
            .err()
            .unwrap()
            .code,
        "tier_locked"
    );
    assert_eq!(
        db.store
            .economy_action(
                user,
                Action::Buy {
                    skin_id: "glacier".into()
                }
            )
            .await
            .err()
            .unwrap()
            .code,
        "insufficient_funds"
    );
    assert_eq!(
        http(
            &app,
            "POST",
            path,
            Some(&one.access_token),
            json!({"action":"claim","tier":1,"coins":100000})
        )
        .await
        .0,
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        http(
            &app,
            "POST",
            path,
            Some(&one.access_token),
            json!({"action":"equip","skin_id":"scout","user_id":two.profile.user_id})
        )
        .await
        .0,
        StatusCode::BAD_REQUEST
    );
    let claims = futures_util::future::join_all(
        (0..8).map(|_| db.store.economy_action(user, Action::Claim { tier: 1 })),
    )
    .await;
    assert!(claims.iter().all(Result::is_ok));
    assert_eq!(db.store.economy(user).await.unwrap().coins, 250);
    let buys = futures_util::future::join_all((0..8).map(|_| {
        db.store.economy_action(
            user,
            Action::Buy {
                skin_id: "phantom".into(),
            },
        )
    }))
    .await;
    assert!(buys.iter().all(Result::is_ok));
    let after = db.store.economy(user).await.unwrap();
    assert_eq!(after.coins, 0);
    assert_eq!(
        after.owned_skins.iter().filter(|s| *s == "phantom").count(),
        1
    );
    db.store
        .economy_action(
            user,
            Action::Equip {
                skin_id: "phantom".into(),
            },
        )
        .await
        .unwrap();
    let session = auth.session(&one.access_token).await.unwrap();
    let ticket = auth.ticket(&session).await.unwrap();
    let identity = auth.consume_ticket(&ticket.ticket).await.unwrap();
    assert_eq!(identity.equipped_skin, "phantom");
    let room = state
        .create_game(fps_backend::game::CreateGame {
            name: "Skins".into(),
            mode: Mode::Deathmatch,
            squad_size: 1,
            team_count: 2,
            map_id: Some("depot".into()),
        })
        .unwrap();
    let player_id = Uuid::new_v4();
    let (_, snapshot) = state
        .join_game_as(
            room.base.match_id,
            player_id,
            "Ignored".into(),
            None,
            Some(&identity),
        )
        .unwrap();
    assert_eq!(snapshot.game.roster[0].skin_id, "phantom");
    assert_eq!(
        snapshot.state.players[0].display_name,
        one.profile.display_name
    );
    assert_eq!(
        db.store.economy(two.profile.user_id).await.unwrap().coins,
        150
    );
    // Recreate the persistence service: ownership and balance are not browser state.
    let restored = Store::from_pool(db.store.pool.clone())
        .await
        .unwrap()
        .economy(user)
        .await
        .unwrap();
    assert_eq!(
        (restored.coins, restored.equipped_skin.as_str()),
        (0, "phantom")
    );
    state.shutdown().await;
    drop(app);
    drop(identity);
    drop(state);
    db.clean().await;
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL pointing to *_test"]
async fn match_rewards_are_idempotent_capped_and_unlock_the_pass() {
    use fps_backend::economy::Action;
    let db = Database::new().await;
    let state = db.state(true).await;
    let one = account(state.auth().unwrap(), "reward_one").await;
    let two = account(state.auth().unwrap(), "reward_two").await;
    let user = one.profile.user_id;
    let mut result = fixture(user);
    result.participants.push(ParticipantResult {
        player_id: Uuid::new_v4(),
        user_id: Some(two.profile.user_id),
        display_name: "Other".into(),
        team_id: 2,
        kills: 1,
        deaths: 15,
    });
    let mut short = result.clone();
    short.match_id = Uuid::new_v4();
    short.started_at = short.finished_at - chrono::Duration::seconds(59);
    db.store.save_result(&short).await.unwrap();
    assert_eq!(db.store.economy(user).await.unwrap().xp, 0);
    let mut inactive = result.clone();
    inactive.match_id = Uuid::new_v4();
    inactive.participants[0].kills = 0;
    inactive.participants[0].deaths = 0;
    db.store.save_result(&inactive).await.unwrap();
    let mut same_team = result.clone();
    same_team.match_id = Uuid::new_v4();
    same_team.participants[1].team_id = 1;
    db.store.save_result(&same_team).await.unwrap();
    assert_eq!(db.store.economy(user).await.unwrap().xp, 0);
    let (a, b) = tokio::join!(db.store.save_result(&result), db.store.save_result(&result));
    a.unwrap();
    b.unwrap();
    let earned = db.store.economy(user).await.unwrap();
    assert_eq!((earned.coins, earned.xp), (230, 400));
    for _ in 0..25 {
        result.match_id = Uuid::new_v4();
        db.store.save_result(&result).await.unwrap();
    }
    let capped = db.store.economy(user).await.unwrap();
    assert_eq!((capped.coins, capped.xp), (1150, 6000));
    for tier in [3, 6, 9, 12] {
        db.store
            .economy_action(user, Action::Claim { tier })
            .await
            .unwrap();
    }
    let unlocked = db.store.economy(user).await.unwrap();
    for skin in ["volt", "bastion", "ronin", "solar"] {
        assert!(unlocked.owned_skins.contains(&skin.into()));
    }
    // The cap resets at UTC midnight, independently of browser time.
    result.match_id = Uuid::new_v4();
    result.started_at += chrono::Duration::days(1);
    result.finished_at += chrono::Duration::days(1);
    db.store.save_result(&result).await.unwrap();
    assert_eq!(db.store.economy(user).await.unwrap().xp, 6400);
    state.shutdown().await;
    drop(state);
    db.clean().await;
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL pointing to *_test"]
async fn result_transactions_are_idempotent_private_and_paginated() {
    let db = Database::new().await;
    let state = db.state(true).await;
    let auth = state.auth().unwrap();
    let one = account(auth, "result_one").await;
    let other = account(auth, "result_other").await;
    let mut first = fixture(one.profile.user_id);
    first.squad_size = 4;
    db.store.save_result(&first).await.unwrap();
    db.store.save_result(&first).await.unwrap();
    let mut second = first.clone();
    second.match_id = Uuid::new_v4();
    second.winner_team_id = None;
    db.store.save_result(&second).await.unwrap();
    let stats = db.store.stats(one.profile.user_id).await.unwrap();
    assert_eq!(
        (
            stats.matches_played,
            stats.wins,
            stats.draws,
            stats.kills,
            stats.deaths
        ),
        (2, 1, 1, 30, 2)
    );
    let page = db
        .store
        .history(one.profile.user_id, 1, None)
        .await
        .unwrap();
    let next = db
        .store
        .history(one.profile.user_id, 1, page.next_cursor)
        .await
        .unwrap();
    assert_eq!(page.results.len(), 1);
    assert_eq!(next.results.len(), 1);
    assert!(next.next_cursor.is_none());
    assert_ne!(page.results[0].match_id, next.results[0].match_id);
    assert_eq!(page.results[0].squad_size, 4);
    assert!(
        db.store
            .result_for(first.match_id, other.profile.user_id)
            .await
            .is_err()
    );
    assert!(
        db.store
            .history(other.profile.user_id, 1, Some(first.match_id))
            .await
            .is_err()
    );
    let app = router(state.clone());
    assert_eq!(
        http(
            &app,
            "GET",
            &format!("/api/v2/results/{}", first.match_id),
            Some(&other.access_token),
            Value::Null
        )
        .await
        .0,
        StatusCode::NOT_FOUND
    );
    // An invalid participant must roll back the match row as well.
    let bad = fixture(Uuid::new_v4());
    assert!(db.store.save_result(&bad).await.is_err());
    let exists: bool =
        sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM match_results WHERE match_id=$1)")
            .bind(bad.match_id)
            .fetch_one(&db.store.pool)
            .await
            .unwrap();
    assert!(!exists);
    state.shutdown().await;
    db.clean().await;
}

type Socket = WebSocketStream<MaybeTlsStream<TcpStream>>;

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL pointing to *_test"]
async fn control_requires_stored_roles_and_accounts_are_audited_and_atomic() {
    let db = Database::new().await;
    let state = db.state(true).await;
    let auth = state.auth().unwrap();
    let user = account(auth, "ordinary_control").await;
    let admin = auth
        .bootstrap_admin("control_admin", PASSWORD.into())
        .await
        .unwrap();
    let login = auth
        .login(Login {
            username: admin.username.clone(),
            password: PASSWORD.into(),
        })
        .await
        .unwrap();
    assert!(login.profile.is_admin);
    assert!(!user.profile.is_admin);
    let app = router(state.clone());
    let path = "/api/v2/control/accounts";
    assert_eq!(
        http(&app, "GET", path, None, Value::Null).await.0,
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(
        http(&app, "GET", path, Some(&user.access_token), Value::Null)
            .await
            .0,
        StatusCode::FORBIDDEN
    );
    assert_eq!(
        http(
            &app,
            "PATCH",
            "/api/v2/profile",
            Some(&user.access_token),
            json!({"is_admin":true})
        )
        .await
        .0,
        StatusCode::BAD_REQUEST
    );
    let created_id = Uuid::new_v4();
    let create = json!({"operation_id":created_id,"username":"managed_control","display_name":"Managed","password":PASSWORD,"role":"user","reason":"Test account management"});
    assert_eq!(
        http(&app, "POST", path, Some(&user.access_token), create.clone())
            .await
            .0,
        StatusCode::FORBIDDEN
    );
    for _ in 0..2 {
        let (status, body) = http(
            &app,
            "POST",
            path,
            Some(&login.access_token),
            create.clone(),
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(body["user_id"], json!(created_id));
        assert_eq!(body["is_admin"], false);
    }
    let change_path = format!("{path}/{created_id}");
    let adjustment = json!({"operation_id":Uuid::new_v4(),"reason":"Economy test","credits_delta":250,"xp_delta":1000,"grant_skin":"solar"});
    let (one, two) = tokio::join!(
        http(
            &app,
            "POST",
            &change_path,
            Some(&login.access_token),
            adjustment.clone()
        ),
        http(
            &app,
            "POST",
            &change_path,
            Some(&login.access_token),
            adjustment.clone()
        )
    );
    assert_eq!(one.0, StatusCode::NO_CONTENT);
    assert_eq!(two.0, StatusCode::NO_CONTENT);
    let wallet = db.store.economy(created_id).await.unwrap();
    assert_eq!((wallet.coins, wallet.xp), (400, 1000));
    assert!(wallet.owned_skins.contains(&"solar".into()));
    assert_eq!(http(&app,"POST",&change_path,Some(&login.access_token),json!({"operation_id":Uuid::new_v4(),"reason":"Bad adjustment","credits_delta":i64::MIN})).await.0,StatusCode::BAD_REQUEST);
    let target_login = auth
        .login(Login {
            username: "managed_control".into(),
            password: PASSWORD.into(),
        })
        .await
        .unwrap();
    assert_eq!(
        http(
            &app,
            "POST",
            &change_path,
            Some(&login.access_token),
            json!({"operation_id":Uuid::new_v4(),"reason":"Suspend test account","disabled":true})
        )
        .await
        .0,
        StatusCode::NO_CONTENT
    );
    assert!(auth.session(&target_login.access_token).await.is_err());
    assert!(
        auth.login(Login {
            username: "managed_control".into(),
            password: PASSWORD.into()
        })
        .await
        .is_err()
    );
    assert_eq!(http(&app,"POST",&change_path,Some(&login.access_token),json!({"operation_id":Uuid::new_v4(),"reason":"Restore test account","disabled":false,"role":"admin"})).await.0,StatusCode::NO_CONTENT);
    let promoted = auth
        .login(Login {
            username: "managed_control".into(),
            password: PASSWORD.into(),
        })
        .await
        .unwrap();
    assert!(promoted.profile.is_admin);
    assert_eq!(
        http(
            &app,
            "POST",
            &format!("{path}/{}", admin.user_id),
            Some(&login.access_token),
            json!({"operation_id":Uuid::new_v4(),"reason":"Self demotion test","role":"user"})
        )
        .await
        .0,
        StatusCode::BAD_REQUEST
    );
    // Concurrent administrators cannot remove each other's access and leave zero active admins.
    let request = |target: Uuid| json!({"operation_id":Uuid::new_v4(),"reason":"Concurrent demotion test","role":"user","target":target});
    let mut a = request(created_id);
    a.as_object_mut().unwrap().remove("target");
    let mut b = request(admin.user_id);
    b.as_object_mut().unwrap().remove("target");
    let admin_path = format!("{path}/{}", admin.user_id);
    let (a, b) = tokio::join!(
        http(&app, "POST", &change_path, Some(&login.access_token), a),
        http(&app, "POST", &admin_path, Some(&promoted.access_token), b)
    );
    assert_ne!(a.0 == StatusCode::NO_CONTENT, b.0 == StatusCode::NO_CONTENT);
    let count: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM accounts WHERE role='admin' AND NOT disabled")
            .fetch_one(&db.store.pool)
            .await
            .unwrap();
    assert_eq!(count, 1);
    let details: String = sqlx::query_scalar("SELECT jsonb_agg(details)::text FROM admin_audit")
        .fetch_one(&db.store.pool)
        .await
        .unwrap();
    assert!(!details.contains(PASSWORD));
    assert!(!details.contains(&login.access_token));
    state.shutdown().await;
    drop(app);
    drop(state);
    db.clean().await;
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL pointing to *_test"]
async fn administrator_practice_is_private_solo_only_and_never_rewards_progress() {
    let db = Database::new().await;
    let state = db.state(true).await;
    let auth = state.auth().unwrap();
    let ordinary = account(auth, "practice_user").await;
    let admin = auth
        .bootstrap_admin("practice_admin", PASSWORD.into())
        .await
        .unwrap();
    let admin = auth
        .login(Login {
            username: admin.username,
            password: PASSWORD.into(),
        })
        .await
        .unwrap();
    let app = router(state.clone());
    let request = json!({"name":"Private test","mode":"capture_the_flag","map_id":"depot","squad_size":1,"team_count":2});
    assert_eq!(
        http(
            &app,
            "POST",
            "/api/v2/control/practice",
            Some(&ordinary.access_token),
            request.clone()
        )
        .await
        .0,
        StatusCode::FORBIDDEN
    );
    let (status, room) = http(
        &app,
        "POST",
        "/api/v2/control/practice",
        Some(&admin.access_token),
        request,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(room["min_players"], 1);
    assert_eq!(room["max_players"], 1);
    assert_eq!(room["practice"], true);
    let id = Uuid::parse_str(room["match_id"].as_str().unwrap()).unwrap();
    assert!(state.list_games().is_empty());
    assert!(state.get_game(id).is_err());
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("ws://{}/api/v2/ws", listener.local_addr().unwrap());
    let server_app = router(state.clone());
    let server = tokio::spawn(async move {
        axum::serve(
            listener,
            server_app.into_make_service_with_connect_info::<std::net::SocketAddr>(),
        )
        .await
        .unwrap()
    });
    let mut user = connect(&url, auth, &ordinary.access_token).await;
    send(
        &mut user,
        json!({"type":"join","match_id":id,"display_name":"Forged admin"}),
    )
    .await;
    assert_eq!(
        receive(&mut user, "error").await["error"]["code"],
        "admin_required"
    );
    let normal = state
        .create_game(CreateGame {
            name: "Ordinary lobby".into(),
            mode: Mode::Deathmatch,
            squad_size: 1,
            team_count: 2,
            map_id: Some("depot".into()),
        })
        .unwrap();
    send(
        &mut user,
        json!({"type":"join","match_id":normal.base.match_id,"display_name":"Player"}),
    )
    .await;
    receive(&mut user, "joined").await;
    send(&mut user, json!({"type":"start_match"})).await;
    assert_eq!(
        receive(&mut user, "error").await["error"]["code"],
        "not_enough_players"
    );
    assert_eq!(
        http(
            &app,
            "POST",
            &format!("/api/v2/control/practice/{}", normal.base.match_id),
            Some(&admin.access_token),
            json!({"action":"refill"})
        )
        .await
        .0,
        StatusCode::FORBIDDEN
    );
    let mut owner = connect(&url, auth, &admin.access_token).await;
    send(
        &mut owner,
        json!({"type":"join","match_id":id,"display_name":"Admin"}),
    )
    .await;
    receive(&mut owner, "joined").await;
    send(&mut owner, json!({"type":"start_match"})).await;
    loop {
        let frame = receive(&mut owner, "snapshot").await;
        if frame["snapshot"]["game"]["phase"] == "running" {
            break;
        }
    }
    let path = format!("/api/v2/control/practice/{id}");
    for action in [
        json!({"action":"refill"}),
        json!({"action":"skin","skin_id":"solar"}),
        json!({"action":"teleport","spawn_index":23}),
        json!({"action":"invulnerable","enabled":true}),
    ] {
        assert_eq!(
            http(&app, "POST", &path, Some(&admin.access_token), action)
                .await
                .0,
            StatusCode::NO_CONTENT
        );
    }
    assert_eq!(
        http(
            &app,
            "POST",
            &path,
            Some(&admin.access_token),
            json!({"action":"damage","amount":75})
        )
        .await
        .0,
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        http(
            &app,
            "POST",
            &path,
            Some(&ordinary.access_token),
            json!({"action":"respawn"})
        )
        .await
        .0,
        StatusCode::FORBIDDEN
    );
    for _ in 0..3 {
        let frame = receive(&mut owner, "snapshot").await;
        assert_ne!(frame["snapshot"]["game"]["phase"], "finished");
    }
    let close = format!("/api/v2/control/rooms/{id}/close");
    assert_eq!(
        http(
            &app,
            "POST",
            &close,
            Some(&admin.access_token),
            json!({"operation_id":Uuid::new_v4(),"reason":"Close isolated test"})
        )
        .await
        .0,
        StatusCode::NO_CONTENT
    );
    timeout(Duration::from_secs(5), async {
        loop {
            match owner.next().await.unwrap().unwrap() {
                Message::Close(_) => break,
                Message::Ping(p) => owner.send(Message::Pong(p)).await.unwrap(),
                _ => {}
            }
        }
    })
    .await
    .unwrap();
    assert_eq!(
        db.store
            .stats(admin.profile.user_id)
            .await
            .unwrap()
            .matches_played,
        0
    );
    let wallet = db.store.economy(admin.profile.user_id).await.unwrap();
    assert_eq!((wallet.coins, wallet.xp), (150, 0));
    assert!(!wallet.owned_skins.contains(&"solar".into()));
    user.close(None).await.unwrap();
    state.shutdown().await;
    server.abort();
    let _ = server.await;
    drop(app);
    drop(state);
    db.clean().await;
}
async fn send(socket: &mut Socket, mut value: Value) {
    value["protocol_version"] = json!(2);
    socket
        .send(Message::Text(value.to_string().into()))
        .await
        .unwrap();
}
async fn receive(socket: &mut Socket, kind: &str) -> Value {
    timeout(Duration::from_secs(8), async {
        loop {
            match socket.next().await.unwrap().unwrap() {
                Message::Text(text) => {
                    let value: Value = serde_json::from_str(&text).unwrap();
                    let schema: Value = serde_json::from_str(include_str!(
                        "../../contracts/websocket.v2.schema.json"
                    ))
                    .unwrap();
                    assert!(
                        jsonschema::validator_for(&schema).unwrap().is_valid(&value),
                        "Invalid wire event: {value}"
                    );
                    if value["type"] == kind {
                        return value;
                    }
                    assert_eq!(value["type"], "snapshot");
                }
                Message::Ping(bytes) => socket.send(Message::Pong(bytes)).await.unwrap(),
                _ => panic!("unexpected socket message"),
            }
        }
    })
    .await
    .unwrap()
}
async fn connect(url: &str, auth: &Auth, token: &str) -> Socket {
    let session = auth.session(token).await.unwrap();
    let ticket = auth.ticket(&session).await.unwrap();
    let (mut socket, _) = connect_async(url).await.unwrap();
    receive(&mut socket, "hello").await;
    send(
        &mut socket,
        json!({"type":"authenticate","ticket":ticket.ticket}),
    )
    .await;
    let authenticated = receive(&mut socket, "authenticated").await;
    assert_eq!(authenticated["user_id"], json!(session.user_id));
    socket
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL pointing to *_test"]
async fn real_authenticated_match_records_server_results_and_logout_closes_socket() {
    let db = Database::new().await;
    let state = db.state(true).await;
    let auth = state.auth().unwrap();
    let one = account(auth, "socket_one").await;
    let two = account(auth, "socket_two").await;
    let app = router(state.clone());
    assert_eq!(
        http(
            &app,
            "POST",
            "/api/v2/matches",
            None,
            json!({"name":"test","mode":"deathmatch","squad_size":1})
        )
        .await
        .0,
        StatusCode::UNAUTHORIZED
    );
    let id = state
        .create_game(CreateGame {
            name: "Authenticated royale".into(),
            mode: Mode::Deathmatch,
            squad_size: 1,
            team_count: 2,
            map_id: Some("depot".into()),
        })
        .unwrap()
        .base
        .match_id;
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("ws://{}/api/v2/ws", listener.local_addr().unwrap());
    let server_app = router(state.clone());
    let server = tokio::spawn(async move {
        axum::serve(
            listener,
            server_app.into_make_service_with_connect_info::<std::net::SocketAddr>(),
        )
        .await
        .unwrap();
    });
    let mut a = connect(&url, auth, &one.access_token).await;
    let mut duplicate = connect(&url, auth, &one.access_token).await;
    let mut b = connect(&url, auth, &two.access_token).await;
    send(
        &mut a,
        json!({"type":"join","match_id":id,"display_name":"Spoofed name","team_id":1}),
    )
    .await;
    let joined = receive(&mut a, "joined").await;
    assert_eq!(
        joined["snapshot"]["players"][0]["display_name"],
        "socket_one"
    );
    send(
        &mut duplicate,
        json!({"type":"join","match_id":id,"display_name":"Duplicate","team_id":2}),
    )
    .await;
    assert_eq!(
        receive(&mut duplicate, "error").await["error"]["code"],
        "account_already_joined"
    );
    send(
        &mut b,
        json!({"type":"join","match_id":id,"display_name":"Two","team_id":2}),
    )
    .await;
    receive(&mut b, "joined").await;
    send(&mut a, json!({"type":"start_match"})).await;
    timeout(Duration::from_secs(30), async {
        loop {
            let snapshot = tokio::select! {
                snapshot = receive(&mut a, "snapshot") => snapshot,
                snapshot = receive(&mut b, "snapshot") => snapshot,
            };
            if snapshot["snapshot"]["game"]["phase"] == "running" {
                break;
            }
        }
    })
    .await
    .unwrap();
    send(&mut b, json!({"type":"leave"})).await;
    receive(&mut b, "left").await;
    let result = timeout(Duration::from_secs(5), async {
        loop {
            if let Ok(result) = db.store.result_for(id, one.profile.user_id).await {
                break result;
            }
            tokio::time::sleep(Duration::from_millis(30)).await;
        }
    })
    .await
    .unwrap();
    assert_eq!(result.winner_team_id, Some(1));
    assert_eq!(result.participants.len(), 2);
    assert_eq!(db.store.stats(one.profile.user_id).await.unwrap().wins, 1);
    assert_eq!(
        db.store
            .stats(two.profile.user_id)
            .await
            .unwrap()
            .matches_played,
        1
    );
    let session = auth.session(&one.access_token).await.unwrap();
    auth.logout(&session, false).await.unwrap();
    timeout(Duration::from_secs(3), async {
        loop {
            match a.next().await {
                Some(Ok(Message::Close(frame))) => {
                    assert_eq!(u16::from(frame.unwrap().code), 1008);
                    break;
                }
                Some(Ok(Message::Ping(bytes))) => a.send(Message::Pong(bytes)).await.unwrap(),
                Some(Ok(Message::Text(_))) => {}
                other => panic!("expected policy close, received {other:?}"),
            }
        }
    })
    .await
    .unwrap();
    drop(a);
    drop(b);
    drop(duplicate);
    state.shutdown().await;
    server.abort();
    let _ = server.await;
    let restarted = db.state(true).await;
    assert_eq!(
        restarted
            .auth()
            .unwrap()
            .store()
            .history(one.profile.user_id, 20, None)
            .await
            .unwrap()
            .results[0]
            .match_id,
        id
    );
    restarted.shutdown().await;
    db.clean().await;
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL pointing to *_test"]
async fn credential_attempts_are_limited_and_unconfigured_storage_is_explicit() {
    let db = Database::new().await;
    let state = db.state(false).await;
    let app = router(state.clone());
    for _ in 0..10 {
        assert_eq!(
            http(
                &app,
                "POST",
                "/api/v2/auth/login",
                None,
                json!({"username":"absent","password":"wrong"})
            )
            .await
            .0,
            StatusCode::UNAUTHORIZED
        );
    }
    assert_eq!(
        http(
            &app,
            "POST",
            "/api/v2/auth/login",
            None,
            json!({"username":"absent","password":"wrong"})
        )
        .await
        .0,
        StatusCode::TOO_MANY_REQUESTS
    );
    let unavailable = AppState::new(Config::default()).unwrap();
    assert_eq!(
        http(
            &router(unavailable.clone()),
            "GET",
            "/api/v2/profile",
            None,
            Value::Null
        )
        .await
        .0,
        StatusCode::SERVICE_UNAVAILABLE
    );
    unavailable.shutdown().await;
    state.shutdown().await;
    db.clean().await;
}

// Cookie credentials are sent only by the browser; every mutation also needs an allowed Origin.
async fn browser_http(
    app: &Router,
    method: &str,
    path: &str,
    cookie: Option<&str>,
    origin: Option<&str>,
    body: Value,
) -> (StatusCode, axum::http::HeaderMap, Value) {
    let mut request = Request::builder()
        .method(method)
        .uri(path)
        .header("content-type", "application/json")
        .header("x-fps-browser-session", "1")
        .header("x-forwarded-proto", "https");
    if let Some(cookie) = cookie {
        request = request.header("cookie", cookie);
    }
    if let Some(origin) = origin {
        request = request.header("origin", origin);
    }
    let response = app
        .clone()
        .oneshot(request.body(Body::from(body.to_string())).unwrap())
        .await
        .unwrap();
    let status = response.status();
    let headers = response.headers().clone();
    let bytes = to_bytes(response.into_body(), 256 * 1024).await.unwrap();
    (
        status,
        headers,
        if bytes.is_empty() {
            Value::Null
        } else {
            serde_json::from_slice(&bytes).unwrap()
        },
    )
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL pointing to *_test"]
async fn browser_cookies_are_httponly_revocable_csrf_protected_and_never_admin_credentials() {
    let db = Database::new().await;
    let state = db.state(true).await;
    account(state.auth().unwrap(), "cookie_player").await;
    let app = router(state.clone());
    let origin = Some("http://127.0.0.1:5173");
    let (status, headers, session) = browser_http(
        &app,
        "POST",
        "/api/v2/auth/login",
        None,
        origin,
        json!({"username":"cookie_player","password":PASSWORD}),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(session["access_token"], "");
    assert_eq!(headers["cache-control"], "no-store");
    let set_cookie = headers["set-cookie"].to_str().unwrap();
    for flag in ["HttpOnly", "Secure", "SameSite=Strict", "Path=/api/v2"] {
        assert!(set_cookie.contains(flag));
    }
    assert!(!set_cookie.contains("Domain="));
    let cookie = set_cookie.split(';').next().unwrap();
    let (status, restored_headers, restored) = browser_http(
        &app,
        "GET",
        "/api/v2/auth/session",
        Some(cookie),
        None,
        Value::Null,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(restored["access_token"], "");
    assert!(
        !restored_headers.contains_key("set-cookie"),
        "A cookie validation must not reissue a credential after a concurrent logout"
    );
    assert_eq!(restored["profile"]["username"], "cookie_player");
    for denied_origin in [None, Some("https://attacker.invalid"), Some("null")] {
        assert_eq!(
            browser_http(
                &app,
                "PATCH",
                "/api/v2/profile",
                Some(cookie),
                denied_origin,
                json!({"display_name":"CSRF"})
            )
            .await
            .0,
            StatusCode::FORBIDDEN
        );
    }
    assert_eq!(
        browser_http(
            &app,
            "PATCH",
            "/api/v2/profile",
            Some(cookie),
            origin,
            json!({"display_name":"Cookie Player"})
        )
        .await
        .0,
        StatusCode::OK
    );
    assert_eq!(
        browser_http(
            &app,
            "GET",
            "/api/v2/admin/overview",
            Some(cookie),
            None,
            Value::Null
        )
        .await
        .0,
        StatusCode::NOT_FOUND
    );
    let tunnel_response = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/api/v2/admin/overview")
                .header("cookie", cookie)
                .header("x-fps-local-tunnel", "1")
                .extension(axum::extract::ConnectInfo(
                    "127.0.0.1:1234".parse::<std::net::SocketAddr>().unwrap(),
                ))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(
        tunnel_response.status(),
        StatusCode::UNAUTHORIZED,
        "A player cookie is never an administrator credential"
    );
    for path in ["/api/v1/matches", "/api/v1/ws"] {
        assert_eq!(
            browser_http(&app, "GET", path, None, None, Value::Null)
                .await
                .0,
            StatusCode::GONE
        );
    }
    let match_body =
        json!({"name":"Cookie arena","mode":"deathmatch","squad_size":1,"team_count":2});
    assert_eq!(
        browser_http(
            &app,
            "POST",
            "/api/v2/matches",
            None,
            origin,
            match_body.clone()
        )
        .await
        .0,
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(
        browser_http(
            &app,
            "POST",
            "/api/v2/matches",
            Some(cookie),
            origin,
            match_body
        )
        .await
        .0,
        StatusCode::CREATED
    );
    let (status, headers, _) = browser_http(
        &app,
        "POST",
        "/api/v2/auth/logout",
        Some(cookie),
        origin,
        Value::Null,
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    assert!(
        headers["set-cookie"]
            .to_str()
            .unwrap()
            .contains("Max-Age=0")
    );
    let (status, headers, _) = browser_http(
        &app,
        "GET",
        "/api/v2/auth/session",
        Some(cookie),
        None,
        Value::Null,
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    assert!(
        headers["set-cookie"]
            .to_str()
            .unwrap()
            .contains("Max-Age=0")
    );
    state.shutdown().await;
    db.clean().await;
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL pointing to *_test"]
async fn captcha_generation_is_rate_limited() {
    let db = Database::new().await;
    let state = db.state(false).await;
    let app = router(state.clone());
    for _ in 0..10 {
        assert_eq!(
            http(&app, "GET", "/api/v2/auth/captcha", None, Value::Null)
                .await
                .0,
            StatusCode::OK
        );
    }
    assert_eq!(
        http(&app, "GET", "/api/v2/auth/captcha", None, Value::Null)
            .await
            .0,
        StatusCode::TOO_MANY_REQUESTS
    );
    state.shutdown().await;
    db.clean().await;
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL pointing to *_test"]
async fn unauthenticated_socket_cannot_extend_authentication_deadline_with_pings() {
    let db = Database::new().await;
    let state = db.state(true).await;
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("ws://{}/api/v2/ws", listener.local_addr().unwrap());
    let app = router(state.clone());
    let server = tokio::spawn(async move {
        axum::serve(listener, app).await.unwrap();
    });
    let (mut socket, _) = connect_async(url).await.unwrap();
    receive(&mut socket, "hello").await;
    send(
        &mut socket,
        json!({"type":"join","match_id":Uuid::new_v4(),"display_name":"Guest"}),
    )
    .await;
    assert_eq!(
        receive(&mut socket, "error").await["error"]["code"],
        "unauthorized"
    );
    timeout(Duration::from_secs(8), async {
        let mut pings = tokio::time::interval(Duration::from_millis(200));
        loop {
            tokio::select! {
                _ = pings.tick() => send(&mut socket, json!({"type":"ping","nonce":1})).await,
                message = socket.next() => match message.unwrap().unwrap() {
                    Message::Close(frame) => {
                        let frame = frame.unwrap();
                        assert_eq!(u16::from(frame.code), 1008);
                        assert_eq!(frame.reason, "Authentication deadline exceeded");
                        break;
                    },
                    Message::Ping(bytes) => socket.send(Message::Pong(bytes)).await.unwrap(),
                    Message::Text(_) => {},
                    other => panic!("unexpected {other:?}"),
                }
            }
        }
    })
    .await
    .unwrap();
    drop(socket);
    state.shutdown().await;
    server.abort();
    let _ = server.await;
    db.clean().await;
}
