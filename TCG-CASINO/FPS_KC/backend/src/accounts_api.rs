use std::net::{IpAddr, SocketAddr};

use axum::{
    Json, Router,
    extract::{
        ConnectInfo, Path, Query, Request, State,
        rejection::{JsonRejection, PathRejection, QueryRejection},
    },
    http::{HeaderMap, HeaderValue, StatusCode, header},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{delete, get, post},
};
use serde::Deserialize;
use uuid::Uuid;

use crate::{
    api::ApiError,
    auth::{self, AccountSession, Auth, ChangePassword, Login, ProfilePatch, Register},
    browser_session,
    domain::WireError,
    lobby::AppState,
};

#[derive(Clone, Copy)]
struct ClientIp(IpAddr);

pub fn client_ip(headers: &HeaderMap, peer: Option<SocketAddr>) -> IpAddr {
    let ip = peer.map(|p| p.ip()).unwrap_or(IpAddr::from([0, 0, 0, 0]));
    if ip.is_loopback() {
        headers
            .get("x-forwarded-for")
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.rsplit(',').next())
            .and_then(|v| v.trim().parse().ok())
            .unwrap_or(ip)
    } else {
        ip
    }
}

pub fn routes(state: AppState) -> Router<AppState> {
    Router::new()
        .route("/api/v2/auth/captcha", get(captcha))
        .route("/api/v2/auth/register", post(register))
        .route("/api/v2/auth/login", post(login))
        .route("/api/v2/auth/session", get(browser_account))
        .route("/api/v2/auth/logout", post(logout))
        .route("/api/v2/auth/logout-all", post(logout_all))
        .route("/api/v2/auth/password", post(change_password))
        .route("/api/v2/auth/ws-ticket", post(ticket))
        .route("/api/v2/profile", get(profile).patch(patch_profile))
        .route("/api/v2/profile/stats", get(stats))
        .route("/api/v2/profile/economy", get(economy).post(economy_action))
        .route("/api/v2/profile/results", get(history))
        .merge(crate::control::routes())
        .route("/api/v2/results/{match_id}", get(result))
        .route("/api/v2/admin/login", post(admin_login))
        .route("/api/v2/admin/logout", post(admin_logout))
        .route("/api/v2/admin/overview", get(admin_overview))
        .route("/api/v2/admin/accounts", get(admin_accounts))
        .route(
            "/api/v2/admin/accounts/{user_id}",
            delete(admin_delete_account),
        )
        .route(
            "/api/v2/admin/accounts/{user_id}/sessions",
            delete(admin_revoke_sessions),
        )
        .layer(middleware::from_fn_with_state(state, sensitive_request))
        .layer(middleware::from_fn(admin_gate))
}

/// Les routes d'administration n'existent que pour le tunnel SSH local : listener Caddy en loopback
/// qui pose `X-FPS-Local-Tunnel: 1` (le listener public le retire). Ailleurs, elles répondent 404.
fn admin_network_allowed(headers: &HeaderMap, peer: Option<SocketAddr>) -> bool {
    // Aucune exception, y compris AUTH_ALLOW_INSECURE_HTTP (activé sur le LAN) : seul le tunnel passe.
    if !peer.is_some_and(|peer| peer.ip().is_loopback()) {
        return false;
    }
    let mut tunnel = headers.get_all("x-fps-local-tunnel").iter();
    tunnel.next().is_some_and(|value| value == "1") && tunnel.next().is_none()
}

async fn admin_gate(request: Request, next: Next) -> Response {
    if !request.uri().path().starts_with("/api/v2/admin") {
        return next.run(request).await;
    }
    let peer = request
        .extensions()
        .get::<ConnectInfo<SocketAddr>>()
        .map(|peer| peer.0);
    if !admin_network_allowed(request.headers(), peer) {
        return StatusCode::NOT_FOUND.into_response();
    }
    let mut response = next.run(request).await;
    let headers = response.headers_mut();
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    headers.insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("no-referrer"),
    );
    response
}

pub fn secure_transport(state: &AppState, headers: &HeaderMap, peer: Option<SocketAddr>) -> bool {
    if state.config().auth_allow_insecure_http {
        return true;
    }
    if !peer.is_some_and(|peer| peer.ip().is_loopback()) {
        return false;
    }
    let mut tunnel = headers.get_all("x-fps-local-tunnel").iter();
    if tunnel.next().is_some_and(|value| value == "1") && tunnel.next().is_none() {
        // Only the loopback-only Caddy listener sets this; the public listener strips it.
        return true;
    }
    let mut forwarded = headers.get_all("x-forwarded-proto").iter();
    if let Some(proto) = forwarded.next() {
        return proto == "https" && forwarded.next().is_none();
    }
    // The browser's localhost URL is transported through the authenticated SSH tunnel.
    headers
        .get(header::HOST)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.parse::<axum::http::uri::Authority>().ok())
        .is_some_and(|host| matches!(host.host(), "localhost" | "127.0.0.1" | "[::1]"))
}

pub fn require_secure(
    state: &AppState,
    headers: &HeaderMap,
    peer: Option<SocketAddr>,
) -> Result<(), ApiError> {
    if secure_transport(state, headers, peer) {
        Ok(())
    } else {
        Err(WireError::new(
            "https_required",
            "Use HTTPS or the documented localhost SSH tunnel for account operations",
        )
        .into())
    }
}

fn service(state: &AppState) -> Result<Auth, ApiError> {
    state.auth().cloned().ok_or_else(|| {
        WireError::new(
            "auth_unavailable",
            "PostgreSQL account storage is not configured",
        )
        .into()
    })
}

pub async fn authorize(
    state: &AppState,
    headers: &HeaderMap,
) -> Result<(Auth, AccountSession), ApiError> {
    let auth = service(state)?;
    let token = browser_session::credential(headers)?;
    let session = auth.session(token).await?;
    Ok((auth, session))
}

async fn sensitive_request(
    State(state): State<AppState>,
    mut request: Request,
    next: Next,
) -> Response {
    let clear_failed_session = request.uri().path() == "/api/v2/auth/session"
        && browser_session::requested(request.headers());
    let expired_cookie = browser_session::set_cookie(request.headers(), "", 0);
    let peer = request
        .extensions()
        .get::<ConnectInfo<SocketAddr>>()
        .map(|peer| peer.0);
    let response = if let Err(error) = service(&state) {
        error.into_response()
    } else if let Err(error) = require_secure(&state, request.headers(), peer) {
        error.into_response()
    } else {
        let ip = client_ip(request.headers(), peer);
        request.extensions_mut().insert(ClientIp(ip));
        next.run(request).await
    };
    let mut response = response;
    if clear_failed_session && response.status() == StatusCode::UNAUTHORIZED {
        response
            .headers_mut()
            .insert(header::SET_COOKIE, expired_cookie);
    }
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, "no-store".parse().unwrap());
    response
        .headers_mut()
        .insert(header::PRAGMA, "no-cache".parse().unwrap());
    response
}

fn body<T>(body: Result<Json<T>, JsonRejection>) -> Result<T, ApiError> {
    body.map(|Json(value)| value).map_err(|error| {
        let (status, code) = match error.status() {
            StatusCode::PAYLOAD_TOO_LARGE => (StatusCode::PAYLOAD_TOO_LARGE, "payload_too_large"),
            StatusCode::UNSUPPORTED_MEDIA_TYPE => {
                (StatusCode::UNSUPPORTED_MEDIA_TYPE, "unsupported_media_type")
            }
            _ => (StatusCode::BAD_REQUEST, "invalid_request"),
        };
        ApiError(status, WireError::new(code, "Invalid JSON body or fields"))
    })
}

async fn register(
    State(state): State<AppState>,
    axum::Extension(ClientIp(ip)): axum::Extension<ClientIp>,
    headers: HeaderMap,
    request: Result<Json<RegisterBody>, JsonRejection>,
) -> Result<Response, ApiError> {
    let auth = service(&state)?;
    auth.charge_attempt(ip)?;
    let request = body(request)?;
    auth.verify_captcha(&request.captcha_id, &request.captcha_answer)?;
    let register = Register {
        username: request.username,
        password: request.password,
        display_name: request.display_name,
    };
    Ok(session_response(
        &headers,
        auth.register(register).await?,
        StatusCode::CREATED,
    ))
}

async fn login(
    State(state): State<AppState>,
    axum::Extension(ClientIp(ip)): axum::Extension<ClientIp>,
    headers: HeaderMap,
    request: Result<Json<Login>, JsonRejection>,
) -> Result<Response, ApiError> {
    let auth = service(&state)?;
    auth.charge_attempt(ip)?;
    Ok(session_response(
        &headers,
        auth.login(body(request)?).await?,
        StatusCode::OK,
    ))
}

fn session_response(
    headers: &HeaderMap,
    mut session: crate::auth::SessionResponse,
    status: StatusCode,
) -> Response {
    if !browser_session::requested(headers) {
        return (status, Json(session)).into_response();
    }
    let age = (session.expires_at - chrono::Utc::now())
        .num_seconds()
        .max(0);
    let cookie = browser_session::set_cookie(headers, &session.access_token, age);
    session.access_token.clear();
    (status, [(header::SET_COOKIE, cookie)], Json(session)).into_response()
}

async fn browser_account(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Response, ApiError> {
    let (auth, session) = authorize(&state, &headers).await?;
    let token = browser_session::credential(&headers)?;
    let mut response = crate::auth::SessionResponse {
        access_token: token.to_owned(),
        token_type: "Bearer",
        expires_at: session.expires_at,
        profile: auth.store().profile(session.user_id).await?,
    };
    // Browser restoration never exposes the cookie credential in JSON.
    if !browser_session::requested(&headers) {
        return Err(auth::unauthorized().into());
    }
    if headers.contains_key(header::AUTHORIZATION) {
        // One-time migration from the old bearer transport.
        Ok(session_response(&headers, response, StatusCode::OK))
    } else {
        // Validation must not reissue a cookie after a concurrent logout has cleared it.
        response.access_token.clear();
        Ok(Json(response).into_response())
    }
}

async fn logout(State(state): State<AppState>, headers: HeaderMap) -> Result<Response, ApiError> {
    let (auth, session) = authorize(&state, &headers).await?;
    auth.logout(&session, false).await?;
    Ok((
        StatusCode::NO_CONTENT,
        [(
            header::SET_COOKIE,
            browser_session::set_cookie(&headers, "", 0),
        )],
    )
        .into_response())
}
async fn logout_all(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Response, ApiError> {
    let (auth, session) = authorize(&state, &headers).await?;
    auth.logout(&session, true).await?;
    Ok((
        StatusCode::NO_CONTENT,
        [(
            header::SET_COOKIE,
            browser_session::set_cookie(&headers, "", 0),
        )],
    )
        .into_response())
}
async fn change_password(
    State(state): State<AppState>,
    headers: HeaderMap,
    axum::Extension(ClientIp(ip)): axum::Extension<ClientIp>,
    request: Result<Json<ChangePassword>, JsonRejection>,
) -> Result<Response, ApiError> {
    let (auth, session) = authorize(&state, &headers).await?;
    auth.charge_attempt(ip)?;
    auth.change_password(&session, body(request)?).await?;
    Ok((
        StatusCode::NO_CONTENT,
        [(
            header::SET_COOKIE,
            browser_session::set_cookie(&headers, "", 0),
        )],
    )
        .into_response())
}
async fn ticket(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<crate::auth::TicketResponse>, ApiError> {
    let (auth, session) = authorize(&state, &headers).await?;
    Ok(Json(auth.ticket(&session).await?))
}
async fn profile(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<crate::persistence::Profile>, ApiError> {
    let (auth, session) = authorize(&state, &headers).await?;
    Ok(Json(auth.store().profile(session.user_id).await?))
}
async fn patch_profile(
    State(state): State<AppState>,
    headers: HeaderMap,
    request: Result<Json<ProfilePatch>, JsonRejection>,
) -> Result<Json<crate::persistence::Profile>, ApiError> {
    let (auth, session) = authorize(&state, &headers).await?;
    Ok(Json(
        auth.patch_profile(session.user_id, body(request)?).await?,
    ))
}
async fn stats(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<crate::persistence::Stats>, ApiError> {
    let (auth, session) = authorize(&state, &headers).await?;
    Ok(Json(auth.store().stats(session.user_id).await?))
}

async fn economy(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<crate::economy::Economy>, ApiError> {
    let (auth, session) = authorize(&state, &headers).await?;
    Ok(Json(auth.store().economy(session.user_id).await?))
}
async fn economy_action(
    State(state): State<AppState>,
    headers: HeaderMap,
    request: Result<Json<crate::economy::Action>, JsonRejection>,
) -> Result<Json<crate::economy::Economy>, ApiError> {
    let (auth, session) = authorize(&state, &headers).await?;
    Ok(Json(
        auth.store()
            .economy_action(session.user_id, body(request)?)
            .await?,
    ))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Page {
    #[serde(default = "page_size")]
    limit: u8,
    before: Option<Uuid>,
}
fn page_size() -> u8 {
    20
}

async fn history(
    State(state): State<AppState>,
    headers: HeaderMap,
    query: Result<Query<Page>, QueryRejection>,
) -> Result<Json<crate::persistence::History>, ApiError> {
    let (auth, session) = authorize(&state, &headers).await?;
    let Query(page) =
        query.map_err(|_| WireError::new("invalid_request", "Invalid history pagination"))?;
    Ok(Json(
        auth.store()
            .history(session.user_id, page.limit, page.before)
            .await?,
    ))
}
async fn result(
    State(state): State<AppState>,
    headers: HeaderMap,
    path: Result<Path<Uuid>, PathRejection>,
) -> Result<Json<crate::persistence::StoredResult>, ApiError> {
    let (auth, session) = authorize(&state, &headers).await?;
    let Path(id) =
        path.map_err(|_| WireError::new("invalid_request", "match_id must be a UUID"))?;
    Ok(Json(auth.store().result_for(id, session.user_id).await?))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RegisterBody {
    username: String,
    password: String,
    display_name: Option<String>,
    captcha_id: String,
    captcha_answer: String,
}

async fn captcha(
    State(state): State<AppState>,
    axum::Extension(ClientIp(ip)): axum::Extension<ClientIp>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let auth = service(&state)?;
    auth.charge_attempt(ip)?;
    let challenge = auth.issue_captcha()?;
    Ok(Json(
        serde_json::json!({"captcha_id": challenge.id, "svg": challenge.svg}),
    ))
}

fn admin_token(headers: &HeaderMap) -> Result<String, ApiError> {
    let denied = || WireError::new("admin_denied", "Admin session is invalid or expired");
    let mut values = headers.get_all(header::AUTHORIZATION).iter();
    let value = values
        .next()
        .and_then(|value| value.to_str().ok())
        .ok_or_else(denied)?;
    if values.next().is_some() {
        return Err(denied().into());
    }
    let (kind, token) = value.split_once(' ').ok_or_else(denied)?;
    if !kind.eq_ignore_ascii_case("Bearer") {
        return Err(denied().into());
    }
    Ok(token.to_owned())
}

fn admin(state: &AppState, headers: &HeaderMap) -> Result<(Auth, String, String), ApiError> {
    let auth = service(state)?;
    let token = admin_token(headers)?;
    let name = auth.admin_check(&token)?;
    Ok((auth, token, name))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct AdminLogin {
    username: String,
    password: String,
}

async fn admin_login(
    State(state): State<AppState>,
    axum::Extension(ClientIp(ip)): axum::Extension<ClientIp>,
    request: Result<Json<AdminLogin>, JsonRejection>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let auth = service(&state)?;
    auth.charge_attempt(ip)?;
    let login = body(request)?;
    let (token, expires_at) = auth
        .admin_login(&login.username, &login.password, ip)
        .await?;
    Ok(Json(
        serde_json::json!({"access_token": token, "token_type": "Bearer", "expires_at": expires_at}),
    ))
}

async fn admin_logout(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<StatusCode, ApiError> {
    let (auth, token, _) = admin(&state, &headers)?;
    auth.admin_logout(&token);
    Ok(StatusCode::NO_CONTENT)
}

async fn admin_overview(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<serde_json::Value>, ApiError> {
    let (auth, _, _) = admin(&state, &headers)?;
    let mut overview = auth.admin_overview().await?;
    overview["live_matches"] = serde_json::json!(state.list_games().len());
    Ok(Json(overview))
}

async fn admin_accounts(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<serde_json::Value>, ApiError> {
    let (auth, _, _) = admin(&state, &headers)?;
    Ok(Json(
        serde_json::json!({"accounts": auth.admin_accounts().await?}),
    ))
}

async fn admin_revoke_sessions(
    State(state): State<AppState>,
    headers: HeaderMap,
    path: Result<Path<Uuid>, PathRejection>,
) -> Result<StatusCode, ApiError> {
    let (auth, _, name) = admin(&state, &headers)?;
    let Path(id) = path.map_err(|_| WireError::new("invalid_request", "user_id must be a UUID"))?;
    tracing::warn!(admin = %name, account = %id, "admin revoked sessions");
    auth.admin_revoke_sessions(id).await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn admin_delete_account(
    State(state): State<AppState>,
    headers: HeaderMap,
    path: Result<Path<Uuid>, PathRejection>,
) -> Result<StatusCode, ApiError> {
    let (auth, _, name) = admin(&state, &headers)?;
    let Path(id) = path.map_err(|_| WireError::new("invalid_request", "user_id must be a UUID"))?;
    tracing::warn!(admin = %name, account = %id, "admin deleted account");
    auth.admin_delete_account(id).await?;
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn admin_routes_are_reachable_only_through_the_local_tunnel() {
        let loopback: Option<SocketAddr> = Some("127.0.0.1:1234".parse().unwrap());
        let mut tunnel = HeaderMap::new();
        tunnel.insert("x-fps-local-tunnel", "1".parse().unwrap());
        assert!(admin_network_allowed(&tunnel, loopback));
        // un pair distant ne passe jamais, même avec l'en-tête
        assert!(!admin_network_allowed(
            &tunnel,
            Some("192.0.2.1:1234".parse().unwrap())
        ));
        // loopback sans en-tête (HTTPS public relayé par Caddy) : refusé
        let mut https = HeaderMap::new();
        https.insert("x-forwarded-proto", "https".parse().unwrap());
        assert!(!admin_network_allowed(&https, loopback));
        assert!(!admin_network_allowed(&HeaderMap::new(), loopback));
        // en-tête dupliqué : refusé
        tunnel.append("x-fps-local-tunnel", "1".parse().unwrap());
        assert!(!admin_network_allowed(&tunnel, loopback));
    }

    #[test]
    fn proxy_tls_headers_are_only_trusted_from_loopback() {
        let state = AppState::new(crate::Config::default()).unwrap();
        let mut headers = HeaderMap::new();
        headers.insert("x-forwarded-proto", "https".parse().unwrap());
        assert!(!secure_transport(
            &state,
            &headers,
            Some("192.0.2.1:1234".parse().unwrap())
        ));
        assert!(secure_transport(
            &state,
            &headers,
            Some("127.0.0.1:1234".parse().unwrap())
        ));
        headers.insert("host", "localhost:5180".parse().unwrap());
        headers.insert("x-forwarded-proto", "http".parse().unwrap());
        assert!(!secure_transport(
            &state,
            &headers,
            Some("127.0.0.1:1234".parse().unwrap())
        ));
        headers.clear();
        headers.insert("host", "127.0.0.1:5180".parse().unwrap());
        assert!(secure_transport(
            &state,
            &headers,
            Some("127.0.0.1:1234".parse().unwrap())
        ));
        assert!(!secure_transport(
            &state,
            &headers,
            Some("192.0.2.1:1234".parse().unwrap())
        ));
    }
}
