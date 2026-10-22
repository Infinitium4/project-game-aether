use std::{sync::OnceLock, time::Duration};

use axum::{
    Router,
    body::{Body, to_bytes},
    http::{Request, StatusCode},
};
use fps_backend::{AppState, Config, domain::CreateMatch, router};
use futures_util::{SinkExt, StreamExt};
use serde_json::{Value, json};
use tokio::{
    net::{TcpListener, TcpStream},
    task::JoinHandle,
    time::timeout,
};
use tokio_tungstenite::{
    MaybeTlsStream, WebSocketStream, connect_async,
    tungstenite::{Message, client::IntoClientRequest},
};
use tower::ServiceExt;
use uuid::Uuid;

type Socket = WebSocketStream<MaybeTlsStream<TcpStream>>;

fn schema() -> &'static jsonschema::Validator {
    static VALIDATOR: OnceLock<jsonschema::Validator> = OnceLock::new();
    VALIDATOR.get_or_init(|| {
        let schema: Value =
            serde_json::from_str(include_str!("../../contracts/websocket.schema.json")).unwrap();
        jsonschema::validator_for(&schema).unwrap()
    })
}

fn schema_v2() -> &'static jsonschema::Validator {
    static VALIDATOR: OnceLock<jsonschema::Validator> = OnceLock::new();
    VALIDATOR.get_or_init(|| {
        let schema: Value =
            serde_json::from_str(include_str!("../../contracts/websocket.v2.schema.json")).unwrap();
        jsonschema::validator_for(&schema).unwrap()
    })
}

async fn http(app: &Router, method: &str, path: &str, body: &str) -> (StatusCode, Value) {
    let response = app
        .clone()
        .oneshot(
            Request::builder()
                .method(method)
                .uri(path)
                .header("content-type", "application/json")
                .body(Body::from(body.to_owned()))
                .unwrap(),
        )
        .await
        .unwrap();
    let status = response.status();
    let bytes = to_bytes(response.into_body(), 64 * 1024).await.unwrap();
    (status, serde_json::from_slice(&bytes).unwrap())
}

struct Server {
    state: AppState,
    url: String,
    task: JoinHandle<()>,
}

impl Server {
    async fn start(config: Config) -> Self {
        let state = AppState::new(config).unwrap();
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("ws://{}/api/v1/ws", listener.local_addr().unwrap());
        let mut shutdown = state.shutdown_signal();
        let app = router(state.clone());
        let task = tokio::spawn(async move {
            axum::serve(listener, app)
                .with_graceful_shutdown(async move {
                    if !*shutdown.borrow() {
                        let _ = shutdown.changed().await;
                    }
                })
                .await
                .unwrap();
        });
        Self { state, url, task }
    }

    async fn connect(&self) -> (Socket, Value) {
        let (mut socket, _) = connect_async(&self.url).await.unwrap();
        let hello = read_type(&mut socket, "hello").await;
        (socket, hello)
    }

    fn create(&self, name: &str, capacity: u8) -> Uuid {
        self.state
            .create_match(CreateMatch {
                name: name.into(),
                max_players: capacity,
            })
            .unwrap()
            .match_id
    }

    async fn stop(self) {
        self.state.shutdown().await;
        timeout(Duration::from_secs(3), self.task)
            .await
            .unwrap()
            .unwrap();
    }
}

async fn send(socket: &mut Socket, mut message: Value) {
    message["protocol_version"] = json!(1);
    socket
        .send(Message::Text(message.to_string().into()))
        .await
        .unwrap();
}

async fn read_json(socket: &mut Socket) -> Value {
    timeout(Duration::from_secs(3), async {
        loop {
            match socket.next().await.unwrap().unwrap() {
                Message::Text(text) => {
                    let value: Value = serde_json::from_str(&text).unwrap();
                    assert!(
                        (if value["protocol_version"] == 2 {
                            schema_v2()
                        } else {
                            schema()
                        })
                        .is_valid(&value),
                        "Wire message violates schema: {value}"
                    );
                    return value;
                }
                Message::Ping(bytes) => socket.send(Message::Pong(bytes)).await.unwrap(),
                other => panic!("Unexpected message: {other:?}"),
            }
        }
    })
    .await
    .unwrap()
}

async fn read_type(socket: &mut Socket, kind: &str) -> Value {
    timeout(Duration::from_secs(3), async {
        loop {
            let value = read_json(socket).await;
            if value["type"] == kind {
                return value;
            }
            assert_eq!(
                value["type"], "snapshot",
                "Unexpected control response: {value}"
            );
        }
    })
    .await
    .unwrap()
}

async fn join(socket: &mut Socket, id: Uuid, name: &str) -> Value {
    send(
        socket,
        json!({"type":"join", "match_id":id, "display_name":name}),
    )
    .await;
    read_type(socket, "joined").await
}

async fn wait_count(state: &AppState, id: Uuid, count: usize) {
    timeout(Duration::from_secs(2), async {
        while state.get_match(id).unwrap().player_count != count {
            tokio::task::yield_now().await;
        }
    })
    .await
    .unwrap();
}

#[test]
fn examples_and_client_shapes_validate() {
    let examples: Vec<Value> =
        serde_json::from_str(include_str!("../../contracts/examples.json")).unwrap();
    for example in examples {
        assert!(schema().is_valid(&example), "{example}");
    }
    for value in [
        json!({"protocol_version":1,"type":"input","sequence":0,"move_x":0,"move_z":0,"jump":false}),
        json!({"protocol_version":1,"type":"input","sequence":1,"move_x":2,"move_z":0,"jump":false}),
        json!({"protocol_version":1,"type":"leave","health":1000}),
    ] {
        assert!(!schema().is_valid(&value));
    }
}

#[tokio::test]
async fn http_health_lobbies_and_uniform_errors() {
    let state = AppState::new(Config::default()).unwrap();
    let app = router(state.clone());
    for path in ["/health/live", "/health/ready"] {
        assert_eq!(
            http(&app, "GET", path, "").await,
            (StatusCode::OK, json!({"status":"ok","protocol_version":1}))
        );
    }
    let (status, created) = http(
        &app,
        "POST",
        "/api/v1/matches",
        r#"{"name":"Arène","max_players":2}"#,
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(created["player_count"], 0);
    assert_eq!(
        http(
            &app,
            "GET",
            &format!("/api/v1/matches/{}", created["match_id"].as_str().unwrap()),
            ""
        )
        .await
        .1,
        created
    );
    assert_eq!(
        http(&app, "GET", "/api/v1/matches", "").await.1["matches"][0],
        created
    );
    for (method, path, body, expected, code) in [
        (
            "POST",
            "/api/v1/matches",
            r#"{"name":" x"}"#,
            StatusCode::BAD_REQUEST,
            "invalid_name",
        ),
        (
            "POST",
            "/api/v1/matches",
            r#"{"name":"x","health":999}"#,
            StatusCode::BAD_REQUEST,
            "invalid_request",
        ),
        (
            "POST",
            "/api/v1/matches",
            r#"{"name":"x","max_players":17}"#,
            StatusCode::BAD_REQUEST,
            "invalid_request",
        ),
        (
            "POST",
            "/api/v1/matches",
            "{",
            StatusCode::BAD_REQUEST,
            "invalid_request",
        ),
        (
            "GET",
            "/api/v1/matches/invalid",
            "",
            StatusCode::BAD_REQUEST,
            "invalid_request",
        ),
        ("GET", "/unknown", "", StatusCode::NOT_FOUND, "not_found"),
        (
            "DELETE",
            "/api/v1/matches",
            "",
            StatusCode::METHOD_NOT_ALLOWED,
            "method_not_allowed",
        ),
    ] {
        let (status, error) = http(&app, method, path, body).await;
        assert_eq!(status, expected);
        assert_eq!(error["error"]["code"], code);
    }
    let (_, error) = http(
        &app,
        "GET",
        &format!("/api/v1/matches/{}", Uuid::new_v4()),
        "",
    )
    .await;
    assert_eq!(error["error"]["code"], "not_found");
    let (status, error) = http(&app, "POST", "/api/v1/matches", &"x".repeat(2049)).await;
    assert_eq!(status, StatusCode::PAYLOAD_TOO_LARGE);
    assert_eq!(error["error"]["code"], "payload_too_large");
    let response = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/v1/matches")
                .body(Body::from(r#"{"name":"x"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::UNSUPPORTED_MEDIA_TYPE);
    state.shutdown().await;
    assert_eq!(
        http(&app, "GET", "/health/ready", "").await.0,
        StatusCode::SERVICE_UNAVAILABLE
    );
}

#[tokio::test]
async fn http_cors_and_origin_policy() {
    let state = AppState::new(Config::default()).unwrap();
    let app = router(state.clone());
    let allowed = app
        .clone()
        .oneshot(
            Request::builder()
                .method("OPTIONS")
                .uri("/api/v1/matches")
                .header("origin", "http://localhost:5173")
                .header("access-control-request-method", "POST")
                .header("access-control-request-headers", "content-type")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(allowed.status(), StatusCode::OK);
    assert_eq!(
        allowed.headers()["access-control-allow-origin"],
        "http://localhost:5173"
    );
    let refused = app
        .oneshot(
            Request::builder()
                .uri("/api/v1/matches")
                .header("origin", "https://untrusted.example")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(refused.status(), StatusCode::FORBIDDEN);
    state.shutdown().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn websocket_two_players_move_leave_disconnect_and_match_isolation() {
    let server = Server::start(Config::default()).await;
    let arena = server.create("Arena", 2);
    let other = server.create("Other", 2);
    let (mut a, hello_a) = server.connect().await;
    let (mut b, hello_b) = server.connect().await;
    let (mut c, _) = server.connect().await;
    assert_eq!(hello_a["identity"], "temporary");
    assert_ne!(hello_a["player_id"], hello_b["player_id"]);
    join(&mut a, arena, "A").await;
    let joined_b = join(&mut b, arena, "B").await;
    assert_eq!(joined_b["snapshot"]["players"].as_array().unwrap().len(), 2);
    join(&mut c, other, "C").await;
    send(
        &mut a,
        json!({"type":"input","sequence":1,"move_x":1,"move_z":0,"jump":true}),
    )
    .await;
    let snapshot = timeout(Duration::from_secs(2), async {
        loop {
            let snapshot = read_type(&mut b, "snapshot").await;
            assert!(
                snapshot["snapshot"]["players"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .any(|p| p["player_id"] == hello_b["player_id"]),
                "Received a stale pre-join snapshot"
            );
            if snapshot["snapshot"]["players"]
                .as_array()
                .unwrap()
                .iter()
                .any(|p| {
                    p["player_id"] == hello_a["player_id"] && p["last_processed_sequence"] == 1
                })
            {
                return snapshot;
            }
        }
    })
    .await
    .unwrap();
    let player = snapshot["snapshot"]["players"]
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["player_id"] == hello_a["player_id"])
        .unwrap();
    assert!(player["position"]["x"].as_f64().unwrap() > 0.0);
    assert!(player["position"]["y"].as_f64().unwrap() > 0.0);
    let isolated = read_type(&mut c, "snapshot").await;
    assert_eq!(isolated["snapshot"]["match_id"], other.to_string());
    assert_eq!(isolated["snapshot"]["players"].as_array().unwrap().len(), 1);
    send(&mut a, json!({"type":"leave"})).await;
    assert_eq!(
        read_type(&mut a, "left").await["match_id"],
        arena.to_string()
    );
    wait_count(&server.state, arena, 1).await;
    join(&mut a, other, "A again").await;
    // Abrupt TCP loss must also invoke membership cleanup.
    drop(b);
    wait_count(&server.state, arena, 0).await;
    a.close(None).await.unwrap();
    c.close(None).await.unwrap();
    drop(a);
    drop(c);
    wait_count(&server.state, other, 0).await;
    server.stop().await;
}

#[tokio::test]
async fn websocket_validation_full_match_and_replayed_input() {
    let server = Server::start(Config::default()).await;
    let arena = server.create("Arena", 2);
    let (mut a, _) = server.connect().await;
    let (mut b, _) = server.connect().await;
    let (mut c, _) = server.connect().await;
    send(
        &mut a,
        json!({"type":"input","sequence":1,"move_x":0,"move_z":0,"jump":false}),
    )
    .await;
    assert_eq!(
        read_type(&mut a, "error").await["error"]["code"],
        "not_joined"
    );
    join(&mut a, arena, "A").await;
    join(&mut b, arena, "B").await;
    send(
        &mut c,
        json!({"type":"join","match_id":arena,"display_name":"C"}),
    )
    .await;
    assert_eq!(
        read_type(&mut c, "error").await["error"]["code"],
        "match_full"
    );
    for (message, code) in [
        (
            json!({"type":"join","match_id":arena,"display_name":"A"}),
            "already_joined",
        ),
        (
            json!({"type":"input","sequence":1,"move_x":2,"move_z":0,"jump":false}),
            "invalid_message",
        ),
        (
            json!({"type":"input","sequence":1,"move_x":0,"move_z":0,"jump":false,"position":{"x":100}}),
            "invalid_message",
        ),
        (
            json!({"type":"input","sequence":0,"move_x":0,"move_z":0,"jump":false}),
            "invalid_sequence",
        ),
    ] {
        send(&mut a, message).await;
        assert_eq!(read_type(&mut a, "error").await["error"]["code"], code);
    }
    send(
        &mut a,
        json!({"type":"input","sequence":2,"move_x":1,"move_z":0,"jump":false}),
    )
    .await;
    send(
        &mut a,
        json!({"type":"input","sequence":2,"move_x":0,"move_z":0,"jump":false}),
    )
    .await;
    assert_eq!(
        read_type(&mut a, "error").await["error"]["code"],
        "invalid_sequence"
    );
    send(&mut a, json!({"type":"ping","nonce":42})).await;
    assert_eq!(read_type(&mut a, "pong").await["nonce"], 42);
    drop(a);
    drop(b);
    drop(c);
    server.stop().await;
}

#[tokio::test]
async fn websocket_origin_connection_quota_and_version_close() {
    let server = Server::start(Config {
        max_connections: 1,
        ..Config::default()
    })
    .await;
    let mut request = server.url.clone().into_client_request().unwrap();
    request
        .headers_mut()
        .insert("origin", "https://untrusted.example".parse().unwrap());
    let error = connect_async(request).await.unwrap_err();
    let tokio_tungstenite::tungstenite::Error::Http(response) = error else {
        panic!("Expected HTTP rejection");
    };
    assert_eq!(response.status(), StatusCode::FORBIDDEN);
    let (mut a, _) = server.connect().await;
    let error = connect_async(&server.url).await.unwrap_err();
    let tokio_tungstenite::tungstenite::Error::Http(response) = error else {
        panic!("Expected quota rejection");
    };
    assert_eq!(response.status(), StatusCode::SERVICE_UNAVAILABLE);
    a.send(Message::Text(
        json!({"protocol_version":2,"type":"leave"})
            .to_string()
            .into(),
    ))
    .await
    .unwrap();
    assert_eq!(
        read_type(&mut a, "error").await["error"]["code"],
        "unsupported_version"
    );
    let Message::Close(Some(frame)) = a.next().await.unwrap().unwrap() else {
        panic!("Expected close");
    };
    assert_eq!(u16::from(frame.code), 1008);
    drop(a);
    server.stop().await;
}

#[tokio::test]
async fn websocket_message_rate_binary_and_size_limits() {
    let server = Server::start(Config::default()).await;
    let (mut flood, _) = server.connect().await;
    for _ in 0..121 {
        flood
            .feed(Message::Text(
                r#"{"protocol_version":1,"type":"ping","nonce":0}"#.into(),
            ))
            .await
            .unwrap();
    }
    flood.flush().await.unwrap();
    for _ in 0..120 {
        read_type(&mut flood, "pong").await;
    }
    assert_eq!(
        read_type(&mut flood, "error").await["error"]["code"],
        "rate_limited"
    );
    drop(flood);
    let (mut binary, _) = server.connect().await;
    binary.send(Message::Binary(vec![0].into())).await.unwrap();
    let Message::Close(Some(frame)) = binary.next().await.unwrap().unwrap() else {
        panic!("Expected close");
    };
    assert_eq!(u16::from(frame.code), 1003);
    drop(binary);
    let (mut large, _) = server.connect().await;
    large
        .send(Message::Text("x".repeat(2049).into()))
        .await
        .unwrap();
    let rejected = timeout(Duration::from_secs(2), large.next()).await.unwrap();
    assert!(!matches!(rejected, Some(Ok(Message::Text(_)))));
    drop(large);
    server.stop().await;
}

#[tokio::test]
async fn shutdown_closes_memberships_and_connections() {
    let server = Server::start(Config::default()).await;
    let arena = server.create("Arena", 2);
    let (mut socket, _) = server.connect().await;
    join(&mut socket, arena, "A").await;
    server.state.shutdown().await;
    timeout(Duration::from_secs(2), async {
        loop {
            if let Message::Close(Some(frame)) = socket.next().await.unwrap().unwrap() {
                assert_eq!(u16::from(frame.code), 1001);
                break;
            }
        }
    })
    .await
    .unwrap();
    assert!(server.state.list_matches().is_empty());
    drop(socket);
    server.stop().await;
}

async fn send_v2(socket: &mut Socket, mut message: Value) {
    message["protocol_version"] = json!(2);
    socket
        .send(Message::Text(message.to_string().into()))
        .await
        .unwrap();
}

#[test]
fn v2_examples_and_new_command_limits_validate() {
    let examples: Vec<Value> =
        serde_json::from_str(include_str!("../../contracts/examples-v2.json")).unwrap();
    for value in examples {
        assert!(schema_v2().is_valid(&value), "{value}");
    }
    for value in [
        json!({"protocol_version":2,"type":"fire","shot_sequence":0,"direction":{"x":1,"y":0,"z":0}}),
        json!({"protocol_version":2,"type":"join","match_id":Uuid::new_v4(),"display_name":"P","team_id":256}),
        json!({"protocol_version":2,"type":"fire","shot_sequence":1,"direction":{"x":1,"y":0,"z":0},"damage":999}),
    ] {
        assert!(!schema_v2().is_valid(&value));
    }
}

#[tokio::test]
async fn v2_http_all_mode_sizes_and_version_isolation() {
    let state = AppState::new(Config::default()).unwrap();
    let app = router(state.clone());
    for mode in ["capture_the_flag", "red_vs_blue", "deathmatch"] {
        for size in 1..=4 {
            let request = json!({"name":"Arena","mode":mode,"squad_size":size,"team_count":2});
            let (status, game) = http(&app, "POST", "/api/v2/matches", &request.to_string()).await;
            assert_eq!(status, StatusCode::CREATED);
            if mode == "deathmatch" {
                assert!(game["max_players"].is_null());
            } else {
                assert_eq!(game["max_players"], size * 2);
            }
            assert!(game["map_id"].is_string());
            assert_eq!(game["min_players"], 2);
            assert_eq!(game["status"], "waiting");
            let id = game["match_id"].as_str().unwrap();
            assert_eq!(
                http(&app, "GET", &format!("/api/v2/matches/{id}"), "")
                    .await
                    .1,
                game
            );
            assert_eq!(
                http(&app, "GET", &format!("/api/v1/matches/{id}"), "")
                    .await
                    .0,
                StatusCode::NOT_FOUND
            );
        }
    }
    assert!(
        http(&app, "GET", "/api/v1/matches", "").await.1["matches"]
            .as_array()
            .unwrap()
            .is_empty()
    );
    assert_eq!(
        http(&app, "GET", "/api/v2/matches", "").await.1["matches"]
            .as_array()
            .unwrap()
            .len(),
        12
    );
    for body in [
        json!({"name":"X","mode":"red_vs_blue","squad_size":2,"team_count":3}),
        json!({"name":"X","mode":"capture_the_flag","squad_size":0}),
        json!({"name":"X","mode":"deathmatch","squad_size":5}),
        json!({"name":"X","mode":"deathmatch","squad_size":1,"map_id":"battle-royale"}),
        json!({"name":"X","mode":"deathmatch","squad_size":1,"map_id":"unknown"}),
        json!({"name":"X","mode":"battle_royale","squad_size":1}),
        json!({"name":"X","mode":"battle_royale","squad_size":3,"team_count":9}),
        json!({"name":"X","mode":"deathmatch","squad_size":1,"winner_team_id":1}),
    ] {
        assert_eq!(
            http(&app, "POST", "/api/v2/matches", &body.to_string())
                .await
                .0,
            StatusCode::BAD_REQUEST
        );
    }
    let legacy = http(&app, "POST", "/api/v1/matches", r#"{"name":"Legacy"}"#)
        .await
        .1;
    assert_eq!(
        http(
            &app,
            "GET",
            &format!("/api/v2/matches/{}", legacy["match_id"].as_str().unwrap()),
            ""
        )
        .await
        .0,
        StatusCode::NOT_FOUND
    );
    state.shutdown().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn v2_real_sockets_manual_start_fire_and_finish_after_opponent_leaves() {
    let server = Server::start(Config {
        tick_hz: 10,
        snapshot_hz: 10,
        ..Config::default()
    })
    .await;
    let game = server
        .state
        .create_game(fps_backend::game::CreateGame {
            name: "Royale".into(),
            mode: fps_backend::game::Mode::Deathmatch,
            squad_size: 1,
            team_count: 2,
            map_id: Some("depot".into()),
        })
        .unwrap();
    let (mut legacy, _) = server.connect().await;
    send(
        &mut legacy,
        json!({"type":"join","match_id":game.base.match_id,"display_name":"Old"}),
    )
    .await;
    assert_eq!(
        read_type(&mut legacy, "error").await["error"]["code"],
        "not_found"
    );
    drop(legacy);
    let url = server.url.replace("/v1/", "/v2/");
    let (mut a, _) = connect_async(&url).await.unwrap();
    let (mut b, _) = connect_async(&url).await.unwrap();
    let hello = read_type(&mut a, "hello").await;
    assert_eq!(hello["protocol_version"], 2);
    read_type(&mut b, "hello").await;
    send_v2(
        &mut a,
        json!({"type":"join","match_id":game.base.match_id,"display_name":"A","team_id":1}),
    )
    .await;
    assert_eq!(
        read_type(&mut a, "joined").await["snapshot"]["game"]["phase"],
        "waiting"
    );
    send_v2(
        &mut a,
        json!({"type":"fire","shot_sequence":1,"direction":{"x":-1,"y":0,"z":0}}),
    )
    .await;
    assert_eq!(
        read_type(&mut a, "error").await["error"]["code"],
        "not_running"
    );
    send_v2(
        &mut b,
        json!({"type":"join","match_id":game.base.match_id,"display_name":"B","team_id":1}),
    )
    .await;
    assert_eq!(
        read_type(&mut b, "error").await["error"]["code"],
        "team_full"
    );
    send_v2(
        &mut b,
        json!({"type":"join","match_id":game.base.match_id,"display_name":"B","team_id":2}),
    )
    .await;
    read_type(&mut b, "joined").await;
    send_v2(&mut b, json!({"type":"start_match"})).await;
    assert_eq!(
        read_type(&mut b, "error").await["error"]["code"],
        "not_host"
    );
    assert_eq!(
        server
            .state
            .get_game(game.base.match_id)
            .unwrap()
            .base
            .status,
        "waiting"
    );
    send_v2(&mut a, json!({"type":"start_match"})).await;
    timeout(Duration::from_secs(30), async {
        loop {
            // Drain both clients so both answer heartbeat pings during the countdown.
            let snapshot = tokio::select! {
                snapshot = read_type(&mut a, "snapshot") => snapshot,
                snapshot = read_type(&mut b, "snapshot") => snapshot,
            };
            if snapshot["snapshot"]["game"]["phase"] == "running" {
                break;
            }
        }
    })
    .await
    .unwrap();
    let (mut late, _) = connect_async(&url).await.unwrap();
    read_type(&mut late, "hello").await;
    send_v2(
        &mut late,
        json!({"type":"join","match_id":game.base.match_id,"display_name":"Late"}),
    )
    .await;
    assert_eq!(
        read_type(&mut late, "error").await["error"]["code"],
        "match_locked"
    );
    drop(late);
    send_v2(
        &mut a,
        json!({"type":"fire","shot_sequence":1,"direction":{"x":0,"y":0,"z":0}}),
    )
    .await;
    assert_eq!(
        read_type(&mut a, "error").await["error"]["code"],
        "invalid_shot"
    );
    // Maps choose spawn positions: wire tests must not assume an unobstructed shot.
    for sequence in 1..=1 {
        send_v2(
            &mut a,
            json!({"type":"fire","shot_sequence":sequence,"direction":{"x":-1,"y":0,"z":0}}),
        )
        .await;
        timeout(Duration::from_secs(2), async {
            loop {
                let snapshot = read_type(&mut a, "snapshot").await;
                if snapshot["snapshot"]["game"]["roster"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .any(|p| {
                        p["player_id"] == hello["player_id"]
                            && p["last_processed_shot_sequence"] == sequence
                    })
                {
                    break;
                }
            }
        })
        .await
        .unwrap();
    }
    send_v2(&mut b, json!({"type":"leave"})).await;
    read_type(&mut b, "left").await;
    let finished = timeout(Duration::from_secs(2), async {
        loop {
            let snapshot = read_type(&mut a, "snapshot").await;
            if snapshot["snapshot"]["game"]["phase"] == "finished" {
                break snapshot;
            }
        }
    })
    .await
    .unwrap();
    assert_eq!(
        server
            .state
            .get_game(game.base.match_id)
            .unwrap()
            .base
            .status,
        "finished"
    );
    assert_eq!(finished["snapshot"]["game"]["result"]["winner_team_id"], 1);
    assert_eq!(finished["snapshot"]["game"]["result"]["reason"], "forfeit");
    drop(a);
    drop(b);
    server.stop().await;
}

#[tokio::test]
async fn required_authentication_never_falls_back_to_guests_without_storage() {
    let state = AppState::new(Config {
        require_auth_for_v2: true,
        ..Config::default()
    })
    .unwrap();
    let app = router(state.clone());
    assert_eq!(
        http(&app, "GET", "/health/ready", "").await.0,
        StatusCode::SERVICE_UNAVAILABLE
    );
    assert_eq!(
        http(&app, "GET", "/api/v1/matches", "").await.0,
        StatusCode::GONE
    );
    assert_eq!(
        http(
            &app,
            "POST",
            "/api/v2/matches",
            r#"{"name":"Guest","mode":"deathmatch","squad_size":1,"team_count":2}"#
        )
        .await
        .0,
        StatusCode::SERVICE_UNAVAILABLE
    );
    state.shutdown().await;
}
