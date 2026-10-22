use std::{env, net::SocketAddr, time::Duration};

use axum::http::{HeaderValue, Uri};

#[derive(Clone, Debug)]
pub struct Config {
    pub bind: SocketAddr,
    pub tick_hz: u32,
    pub snapshot_hz: u32,
    pub max_matches: usize,
    pub max_connections: usize,
    pub max_connections_per_ip: usize,
    pub empty_match_ttl: Duration,
    pub allowed_origins: Vec<HeaderValue>,
    pub require_auth_for_v2: bool,
    pub auth_allow_insecure_http: bool,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            bind: "127.0.0.1:3000".parse().unwrap(),
            tick_hz: 60,
            snapshot_hz: 20,
            max_matches: 32,
            max_connections: 256,
            max_connections_per_ip: 16,
            empty_match_ttl: Duration::from_secs(60),
            require_auth_for_v2: false,
            auth_allow_insecure_http: false,
            allowed_origins: vec![
                HeaderValue::from_static("http://localhost:5173"),
                HeaderValue::from_static("http://127.0.0.1:5173"),
            ],
        }
    }
}

impl Config {
    pub fn from_env() -> Result<Self, String> {
        let defaults = Self::default();
        let config = Self {
            bind: env_value("BIND_ADDR", defaults.bind)?,
            tick_hz: env_value("TICK_HZ", defaults.tick_hz)?,
            snapshot_hz: env_value("SNAPSHOT_HZ", defaults.snapshot_hz)?,
            max_matches: env_value("MAX_MATCHES", defaults.max_matches)?,
            max_connections: env_value("MAX_CONNECTIONS", defaults.max_connections)?,
            max_connections_per_ip: env_value(
                "MAX_CONNECTIONS_PER_IP",
                defaults.max_connections_per_ip,
            )?,
            empty_match_ttl: Duration::from_secs(env_value("EMPTY_MATCH_TTL_SECS", 60)?),
            require_auth_for_v2: env_value("REQUIRE_AUTH_FOR_V2", false)?,
            auth_allow_insecure_http: env_value("AUTH_ALLOW_INSECURE_HTTP", false)?,
            allowed_origins: match env::var("ALLOWED_ORIGINS") {
                Ok(value) => value
                    .split(',')
                    .map(|s| HeaderValue::from_str(s.trim()).map_err(|e| e.to_string()))
                    .collect::<Result<_, _>>()?,
                Err(env::VarError::NotPresent) => defaults.allowed_origins,
                Err(e) => return Err(e.to_string()),
            },
        };
        config.validate()?;
        Ok(config)
    }

    pub fn validate(&self) -> Result<(), String> {
        if !(1..=1024).contains(&self.max_connections_per_ip) {
            return Err("MAX_CONNECTIONS_PER_IP must be in 1..=1024".into());
        }
        if !(10..=128).contains(&self.tick_hz) {
            return Err("TICK_HZ must be in 10..=128".into());
        }
        if !(1..=60).contains(&self.snapshot_hz) || self.snapshot_hz > self.tick_hz {
            return Err("SNAPSHOT_HZ must be in 1..=60 and <= TICK_HZ".into());
        }
        if !(1..=1024).contains(&self.max_matches)
            || !(1..=4096).contains(&self.max_connections)
            || !(1..=3600).contains(&self.empty_match_ttl.as_secs())
        {
            return Err("invalid match, connection or expiry limits".into());
        }
        if self.allowed_origins.is_empty() {
            return Err("ALLOWED_ORIGINS must contain at least one explicit origin".into());
        }
        for origin in &self.allowed_origins {
            let text = origin.to_str().map_err(|e| e.to_string())?;
            let uri: Uri = text
                .parse()
                .map_err(|e: axum::http::uri::InvalidUri| e.to_string())?;
            if !matches!(uri.scheme_str(), Some("http" | "https"))
                || uri.authority().is_none()
                || uri
                    .authority()
                    .is_some_and(|a| a.as_str().contains('@') || a.as_str().contains('*'))
                || uri.path_and_query().is_some_and(|p| p.as_str() != "/")
                || text.ends_with('/')
            {
                return Err(
                    "origins must be http(s)://host[:port] without path or wildcard".into(),
                );
            }
        }
        Ok(())
    }
}

fn env_value<T: std::str::FromStr>(name: &str, default: T) -> Result<T, String> {
    match env::var(name) {
        Ok(value) => value.parse().map_err(|_| format!("invalid {name}")),
        Err(env::VarError::NotPresent) => Ok(default),
        Err(e) => Err(e.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_bad_frequencies_and_wildcard_origins() {
        let mut config = Config {
            snapshot_hz: 61,
            ..Config::default()
        };
        assert!(config.validate().is_err());
        config.snapshot_hz = 20;
        for invalid in [
            "*",
            "http://*",
            "http://user@host",
            "http://host/path",
            "http://host/",
        ] {
            config.allowed_origins = vec![HeaderValue::from_static(invalid)];
            assert!(
                config.validate().is_err(),
                "Accepted invalid origin {invalid}"
            );
        }
        assert!(Config::default().validate().is_ok());
    }
}
