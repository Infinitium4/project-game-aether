use fps_backend::{AppState, Config, observability, router};

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    observability::init();
    if std::env::args().nth(1).as_deref() == Some("bootstrap-admin") {
        use std::io::Read;
        let name = std::env::args()
            .nth(2)
            .ok_or("bootstrap-admin requires a username; password is read from stdin")?;
        let mut password = String::new();
        std::io::stdin().take(130).read_to_string(&mut password)?;
        let password = password.trim_end_matches(['\r', '\n']).to_owned();
        let store = fps_backend::persistence::Store::connect(&std::env::var("DATABASE_URL")?)
            .await
            .map_err(|e| std::io::Error::other(e.message))?;
        let auth = fps_backend::auth::Auth::new(store)
            .await
            .map_err(|e| std::io::Error::other(e.message))?;
        let profile = auth
            .bootstrap_admin(&name, password)
            .await
            .map_err(|e| std::io::Error::other(e.message))?;
        println!("Administrator created: {}", profile.username);
        return Ok(());
    }
    let config = Config::from_env().map_err(std::io::Error::other)?;
    let listener = tokio::net::TcpListener::bind(config.bind).await?;
    tracing::info!(address = %listener.local_addr()?, tick_hz = config.tick_hz, snapshot_hz = config.snapshot_hz, "FPS server listening");
    let state = if let Ok(url) = std::env::var("DATABASE_URL") {
        let store = fps_backend::persistence::Store::connect(&url)
            .await
            .map_err(|e| std::io::Error::other(e.message))?;
        let auth = fps_backend::auth::Auth::new(store)
            .await
            .map_err(|e| std::io::Error::other(e.message))?;
        AppState::with_auth(config, auth)
    } else {
        AppState::new(config)
    }
    .map_err(std::io::Error::other)?;
    let shutdown_state = state.clone();
    axum::serve(
        listener,
        router(state.clone()).into_make_service_with_connect_info::<std::net::SocketAddr>(),
    )
    .with_graceful_shutdown(async move {
        wait_for_shutdown().await;
        tracing::info!("server stopping");
        shutdown_state.shutdown().await;
    })
    .await?;
    state.shutdown().await;
    Ok(())
}

async fn wait_for_shutdown() {
    #[cfg(unix)]
    {
        let mut terminate =
            tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
                .expect("install SIGTERM handler");
        tokio::select! {
            result = tokio::signal::ctrl_c() => { result.expect("install Ctrl-C handler"); },
            _ = terminate.recv() => {},
        }
    }
    #[cfg(not(unix))]
    tokio::signal::ctrl_c()
        .await
        .expect("install Ctrl-C handler");
}
