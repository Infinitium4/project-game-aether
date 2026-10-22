use axum::{
    Json, Router,
    extract::{
        DefaultBodyLimit, Path, State, WebSocketUpgrade,
        rejection::{JsonRejection, PathRejection},
        ws::rejection::WebSocketUpgradeRejection,
    },
    http::{HeaderMap, HeaderName, Method, StatusCode, header},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::get,
};
use serde_json::json;
use tower_http::{cors::CorsLayer, trace::TraceLayer};
use uuid::Uuid;

use crate::{
    domain::{CreateMatch, MAX_MESSAGE_BYTES, WireError},
    lobby::AppState,
    network,
};

pub struct ApiError(pub StatusCode, pub WireError);

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let mut response = (self.0, Json(json!({"error":self.1}))).into_response();
        if self.0 == StatusCode::UNAUTHORIZED {
            response
                .headers_mut()
                .insert(header::WWW_AUTHENTICATE, "Bearer".parse().unwrap());
        }
        if self.0 == StatusCode::TOO_MANY_REQUESTS {
            response
                .headers_mut()
                .insert(header::RETRY_AFTER, "60".parse().unwrap());
        }
        response
    }
}

impl From<WireError> for ApiError {
    fn from(error: WireError) -> Self {
        let status = match error.code {
            "not_found" => StatusCode::NOT_FOUND,
            "admin_required" => StatusCode::FORBIDDEN,
            "rate_limited" => StatusCode::TOO_MANY_REQUESTS,
            "unauthorized" | "invalid_credentials" | "admin_denied" => StatusCode::UNAUTHORIZED,
            "username_taken" | "account_already_joined" => StatusCode::CONFLICT,
            "https_required" => StatusCode::UPGRADE_REQUIRED,
            "auth_unavailable" | "auth_busy" | "database_unavailable" | "admin_unavailable" => {
                StatusCode::SERVICE_UNAVAILABLE
            }
            "capacity_reached" | "shutting_down" => StatusCode::SERVICE_UNAVAILABLE,
            _ => StatusCode::BAD_REQUEST,
        };
        Self(status, error)
    }
}

pub fn router(state: AppState) -> Router {
    let cors = CorsLayer::new()
        .allow_origin(state.config().allowed_origins.clone())
        .allow_methods([Method::GET, Method::POST, Method::PATCH, Method::DELETE])
        .allow_headers([
            header::CONTENT_TYPE,
            header::AUTHORIZATION,
            HeaderName::from_static(crate::browser_session::BROWSER_HEADER),
        ])
        .allow_credentials(true);
    Router::new()
        .route("/health/live", get(live))
        .route("/health/ready", get(ready))
        .route("/api/v1/matches", get(list_matches).post(create_match))
        .route("/api/v1/matches/{match_id}", get(get_match))
        .route("/api/v1/ws", get(websocket))
        .route("/api/v2/matches", get(list_games).post(create_game))
        .route("/api/v2/matches/{match_id}", get(get_game))
        .route("/api/v2/ws", get(websocket_v2))
        .merge(crate::accounts_api::routes(state.clone()))
        .fallback(|| async {
            ApiError(
                StatusCode::NOT_FOUND,
                WireError::new("not_found", "Route not found"),
            )
        })
        .method_not_allowed_fallback(|| async {
            ApiError(
                StatusCode::METHOD_NOT_ALLOWED,
                WireError::new("method_not_allowed", "Method not allowed"),
            )
        })
        .layer(DefaultBodyLimit::max(MAX_MESSAGE_BYTES))
        .layer(cors)
        .layer(middleware::from_fn_with_state(
            state.clone(),
            enforce_origin,
        ))
        .layer(TraceLayer::new_for_http())
        .with_state(state)
}

async fn enforce_origin(
    State(state): State<AppState>,
    request: axum::extract::Request,
    next: Next,
) -> Response {
    let mut origins = request.headers().get_all(header::ORIGIN).iter();
    if let Some(origin) = origins.next()
        && (origins.next().is_some() || !state.config().allowed_origins.contains(origin))
    {
        return ApiError(
            StatusCode::FORBIDDEN,
            WireError::new("forbidden_origin", "Origin is not allowed"),
        )
        .into_response();
    }
    let cookie_auth = !request.headers().contains_key(header::AUTHORIZATION)
        && crate::browser_session::cookie(request.headers()).is_ok_and(|cookie| cookie.is_some());
    if !matches!(
        *request.method(),
        Method::GET | Method::HEAD | Method::OPTIONS
    ) && (cookie_auth || crate::browser_session::requested(request.headers()))
        && !request.headers().contains_key(header::ORIGIN)
    {
        return ApiError(
            StatusCode::FORBIDDEN,
            WireError::new(
                "forbidden_origin",
                "Browser mutations require an allowed Origin",
            ),
        )
        .into_response();
    }
    if state.account_required() && request.uri().path().starts_with("/api/v1/") {
        return ApiError(
            StatusCode::GONE,
            WireError::new(
                "legacy_disabled",
                "Legacy guest endpoints are disabled on this server",
            ),
        )
        .into_response();
    }
    if state.auth().is_some()
        && (request.headers().contains_key(header::AUTHORIZATION) || cookie_auth)
    {
        let peer = request
            .extensions()
            .get::<axum::extract::ConnectInfo<std::net::SocketAddr>>()
            .map(|peer| peer.0);
        if let Err(error) = crate::accounts_api::require_secure(&state, request.headers(), peer) {
            return error.into_response();
        }
    }
    next.run(request).await
}

async fn live() -> Json<serde_json::Value> {
    Json(json!({"status":"ok", "protocol_version":1}))
}

async fn ready(State(state): State<AppState>) -> Result<Json<serde_json::Value>, ApiError> {
    if state.is_shutting_down() {
        return Err(WireError::new("shutting_down", "Server is stopping").into());
    }
    if state.account_required() && state.auth().is_none() {
        return Err(WireError::new(
            "auth_unavailable",
            "Required account storage is not configured",
        )
        .into());
    }
    if let Some(auth) = state.auth()
        && !auth.store().healthy().await
    {
        return Err(
            WireError::new("database_unavailable", "Persistent storage is unavailable").into(),
        );
    }
    Ok(live().await)
}

async fn list_matches(State(state): State<AppState>) -> Json<serde_json::Value> {
    Json(json!({"matches":state.list_matches()}))
}

async fn create_match(
    State(state): State<AppState>,
    body: Result<Json<CreateMatch>, JsonRejection>,
) -> Result<Response, ApiError> {
    let Json(request) = body.map_err(|rejection| {
        let (status, code, message) = match rejection.status() {
            StatusCode::PAYLOAD_TOO_LARGE => (
                StatusCode::PAYLOAD_TOO_LARGE,
                "payload_too_large",
                "Request body is too large",
            ),
            StatusCode::UNSUPPORTED_MEDIA_TYPE => (
                StatusCode::UNSUPPORTED_MEDIA_TYPE,
                "unsupported_media_type",
                "Expected application/json",
            ),
            _ => (
                StatusCode::BAD_REQUEST,
                "invalid_request",
                "Invalid JSON or request fields",
            ),
        };
        ApiError(status, WireError::new(code, message))
    })?;
    let info = state.create_match(request)?;
    let location = format!("/api/v1/matches/{}", info.match_id);
    Ok((
        StatusCode::CREATED,
        [(header::LOCATION, location)],
        Json(info),
    )
        .into_response())
}

async fn get_match(
    State(state): State<AppState>,
    path: Result<Path<Uuid>, PathRejection>,
) -> Result<Json<crate::domain::MatchInfo>, ApiError> {
    let Path(id) = path.map_err(|_| {
        ApiError(
            StatusCode::BAD_REQUEST,
            WireError::new("invalid_request", "match_id must be a UUID"),
        )
    })?;
    Ok(Json(state.get_match(id)?))
}

async fn websocket(
    State(state): State<AppState>,
    upgrade: Result<WebSocketUpgrade, WebSocketUpgradeRejection>,
    request: axum::extract::Request,
) -> Result<Response, ApiError> {
    upgrade_socket(state, upgrade, 1, &request)
}

async fn websocket_v2(
    State(state): State<AppState>,
    upgrade: Result<WebSocketUpgrade, WebSocketUpgradeRejection>,
    request: axum::extract::Request,
) -> Result<Response, ApiError> {
    upgrade_socket(state, upgrade, 2, &request)
}

fn upgrade_socket(
    state: AppState,
    upgrade: Result<WebSocketUpgrade, WebSocketUpgradeRejection>,
    version: u16,
    request: &axum::extract::Request,
) -> Result<Response, ApiError> {
    let peer = request
        .extensions()
        .get::<axum::extract::ConnectInfo<std::net::SocketAddr>>()
        .map(|peer| peer.0);
    let secure = crate::accounts_api::secure_transport(&state, request.headers(), peer);
    if version == 2 && state.account_required() {
        crate::accounts_api::require_secure(&state, request.headers(), peer)?;
    }
    let upgrade = upgrade.map_err(|rejection| {
        ApiError(
            if rejection.status() == StatusCode::UPGRADE_REQUIRED {
                StatusCode::UPGRADE_REQUIRED
            } else {
                StatusCode::BAD_REQUEST
            },
            WireError::new(
                "websocket_required",
                "A valid WebSocket upgrade is required",
            ),
        )
    })?;
    if state.is_shutting_down() {
        return Err(WireError::new("shutting_down", "Server is stopping").into());
    }
    let permit = state
        .connections()
        .try_acquire_owned()
        .map_err(|_| WireError::new("capacity_reached", "Maximum number of connections reached"))?;
    let ip_permit =
        state.reserve_ip_connection(crate::accounts_api::client_ip(request.headers(), peer))?;
    Ok(upgrade
        .max_message_size(MAX_MESSAGE_BYTES)
        .max_frame_size(MAX_MESSAGE_BYTES)
        .max_write_buffer_size(64 * 1024)
        .write_buffer_size(0)
        .on_upgrade(move |socket| async move {
            let _ip_permit = ip_permit;
            network::session(socket, state, permit, version, secure).await
        }))
}

async fn list_games(State(state): State<AppState>) -> Json<serde_json::Value> {
    Json(json!({"matches": state.list_games()}))
}

async fn create_game(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: Result<Json<crate::game::CreateGame>, JsonRejection>,
) -> Result<Response, ApiError> {
    if state.account_required() {
        crate::accounts_api::authorize(&state, &headers).await?;
    }
    let Json(request) = body.map_err(|rejection| {
        let (status, code) = match rejection.status() {
            StatusCode::PAYLOAD_TOO_LARGE => (StatusCode::PAYLOAD_TOO_LARGE, "payload_too_large"),
            StatusCode::UNSUPPORTED_MEDIA_TYPE => {
                (StatusCode::UNSUPPORTED_MEDIA_TYPE, "unsupported_media_type")
            }
            _ => (StatusCode::BAD_REQUEST, "invalid_request"),
        };
        ApiError(
            status,
            WireError::new(code, "Invalid JSON body or game settings"),
        )
    })?;
    let info = state.create_game(request)?;
    let location = format!("/api/v2/matches/{}", info.base.match_id);
    Ok((
        StatusCode::CREATED,
        [(header::LOCATION, location)],
        Json(info),
    )
        .into_response())
}

async fn get_game(
    State(state): State<AppState>,
    path: Result<Path<Uuid>, PathRejection>,
) -> Result<Json<crate::game::MatchInfoV2>, ApiError> {
    let Path(id) = path.map_err(|_| {
        ApiError(
            StatusCode::BAD_REQUEST,
            WireError::new("invalid_request", "match_id must be a UUID"),
        )
    })?;
    Ok(Json(state.get_game(id)?))
}
