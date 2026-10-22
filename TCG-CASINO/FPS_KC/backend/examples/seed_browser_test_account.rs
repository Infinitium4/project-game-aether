//! Fixture setup for browser tests. Refuses every database outside *_test.
use std::str::FromStr;

use fps_backend::{
    auth::{Auth, Register},
    persistence::Store,
};
use sqlx::postgres::PgConnectOptions;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let url = std::env::var("TEST_DATABASE_URL")?;
    let options = PgConnectOptions::from_str(&url)?;
    if !options
        .get_database()
        .is_some_and(|name| name.ends_with("_test"))
    {
        return Err("Browser fixtures require an isolated *_test database".into());
    }
    let store = Store::connect(&url)
        .await
        .map_err(|e| std::io::Error::other(e.message))?;
    let auth = Auth::new(store)
        .await
        .map_err(|e| std::io::Error::other(e.message))?;
    if std::env::var("KC_E2E_ADMIN").as_deref() == Ok("1") {
        auth.bootstrap_admin(
            &std::env::var("KC_E2E_USERNAME")?,
            std::env::var("KC_E2E_PASSWORD")?,
        )
        .await
        .map_err(|e| std::io::Error::other(e.message))?;
        return Ok(());
    }
    auth.register(Register {
        username: std::env::var("KC_E2E_USERNAME")?,
        password: std::env::var("KC_E2E_PASSWORD")?,
        display_name: None,
    })
    .await
    .map_err(|e| std::io::Error::other(e.message))?;
    Ok(())
}
