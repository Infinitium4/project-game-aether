use std::{
    collections::{HashMap, VecDeque},
    net::IpAddr,
    sync::{Arc, Mutex},
    time::Duration,
};

use argon2::{Algorithm, Argon2, Params, PasswordHasher, PasswordVerifier, Version};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use sqlx::Row;
use tokio::{
    sync::{Semaphore, watch},
    time::Instant,
};
use uuid::Uuid;

use crate::{
    captcha::{Captchas, Challenge},
    domain::{WireError, validate_name},
    persistence::{Profile, Store, database_error},
};

const SESSION_SECONDS: i64 = 7 * 24 * 3600;
/// Durée maximale d'une session d'administration, et inactivité tolérée.
const ADMIN_SECONDS: u64 = 3600;
const ADMIN_IDLE_SECONDS: u64 = 900;
/// Échecs tolérés par identifiant sur la fenêtre de verrouillage.
const ADMIN_MAX_FAILURES: usize = 5;
const ADMIN_LOCK_SECONDS: u64 = 900;

#[derive(Clone)]
pub struct Auth(Arc<Inner>);
struct Inner {
    store: Store,
    hash_slots: Arc<Semaphore>,
    dummy_hash: String,
    attempts: Mutex<AttemptBudget>,
    revoked: Mutex<HashMap<Uuid, watch::Sender<bool>>>,
    captchas: Captchas,
    /// Comptes de `ADMIN_ACCOUNTS` (un identifiant et un hash Argon2id chacun) ; vide = dashboard désactivé.
    admins: Vec<AdminAccount>,
    admin_tokens: Mutex<HashMap<Vec<u8>, AdminToken>>,
    /// Échecs récents par identifiant administrateur (`*` pour tous les identifiants inconnus).
    admin_failures: Mutex<HashMap<String, VecDeque<Instant>>>,
}

struct AdminAccount {
    name: String,
    hash: String,
}

struct AdminToken {
    name: String,
    expires: Instant,
    seen: Instant,
}

/// `ADMIN_ACCOUNTS` : `nom:$argon2id$...;autre:$argon2id$...`. Les entrées mal formées sont ignorées.
fn parse_admins(raw: &str) -> Vec<AdminAccount> {
    raw.split(';')
        .filter(|entry| !entry.trim().is_empty())
        .filter_map(|entry| {
            let parsed = entry.trim().split_once(':').and_then(|(name, hash)| {
                let name = name.trim().to_ascii_lowercase();
                let hash = hash.trim();
                let valid = (3..=32).contains(&name.len())
                    && name.bytes().all(|b| {
                        b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_' || b == b'-'
                    })
                    && hash.starts_with("$argon2id$");
                valid.then(|| AdminAccount {
                    name,
                    hash: hash.to_owned(),
                })
            });
            if parsed.is_none() {
                tracing::warn!("ignored a malformed ADMIN_ACCOUNTS entry");
            }
            parsed
        })
        .collect()
}

#[derive(Default)]
struct AttemptBudget {
    ips: HashMap<IpAddr, VecDeque<Instant>>,
    all: VecDeque<Instant>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Register {
    pub username: String,
    pub password: String,
    pub display_name: Option<String>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Login {
    pub username: String,
    pub password: String,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ChangePassword {
    pub current_password: String,
    pub new_password: String,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ProfilePatch {
    pub display_name: Option<String>,
    pub bio: Option<String>,
    pub avatar_color: Option<String>,
}

#[derive(Serialize)]
pub struct SessionResponse {
    pub access_token: String,
    pub token_type: &'static str,
    pub expires_at: DateTime<Utc>,
    pub profile: Profile,
}
#[derive(Serialize)]
pub struct TicketResponse {
    pub ticket: String,
    pub expires_at: DateTime<Utc>,
}

#[derive(Clone)]
pub struct AccountSession {
    pub session_id: Uuid,
    pub user_id: Uuid,
    pub expires_at: DateTime<Utc>,
}
pub struct SocketAccount {
    pub session: AccountSession,
    pub profile: Profile,
    pub revoked: watch::Receiver<bool>,
    pub equipped_skin: String,
}

pub fn unauthorized() -> WireError {
    WireError::new("unauthorized", "Session is invalid or expired")
}

fn argon() -> Argon2<'static> {
    Argon2::new(
        Algorithm::Argon2id,
        Version::V0x13,
        Params::new(19_456, 2, 1, Some(32)).expect("valid Argon2 parameters"),
    )
}

pub(crate) fn username(value: &str) -> Result<String, WireError> {
    if !(3..=24).contains(&value.len())
        || !value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_')
    {
        return Err(WireError::new(
            "invalid_request",
            "username must be 3..=24 ASCII letters, digits or underscores",
        ));
    }
    Ok(value.to_ascii_lowercase())
}

pub(crate) fn password(value: &str, new: bool) -> Result<(), WireError> {
    if value.is_empty() || value.len() > 128 || (new && value.chars().count() < 12) {
        return Err(WireError::new(
            "invalid_request",
            "New passwords need at least 12 characters and all passwords are limited to 128 UTF-8 bytes",
        ));
    }
    Ok(())
}

fn token() -> Result<String, WireError> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes)
        .map_err(|_| WireError::new("auth_unavailable", "Secure randomness is unavailable"))?;
    Ok(hex::encode(bytes))
}

pub fn token_hash(value: &str) -> Result<Vec<u8>, WireError> {
    if value.len() != 64
        || !value
            .bytes()
            .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
    {
        return Err(unauthorized());
    }
    Ok(Sha256::digest(value.as_bytes()).to_vec())
}

impl Auth {
    pub async fn new(store: Store) -> Result<Self, WireError> {
        let admins = std::env::var("ADMIN_ACCOUNTS")
            .map(|raw| parse_admins(&raw))
            .unwrap_or_default();
        if admins.is_empty() {
            tracing::info!("no ADMIN_ACCOUNTS configured; admin dashboard disabled");
        }
        Self::with_admins(store, admins).await
    }

    async fn with_admins(store: Store, admins: Vec<AdminAccount>) -> Result<Self, WireError> {
        let dummy_hash = tokio::task::spawn_blocking(|| {
            argon()
                .hash_password(b"dummy-not-an-account-password")
                .map(|hash| hash.to_string())
        })
        .await
        .map_err(|_| WireError::new("auth_unavailable", "Password worker failed"))?
        .map_err(|_| WireError::new("auth_unavailable", "Password hashing failed"))?;
        Ok(Self(Arc::new(Inner {
            store,
            hash_slots: Arc::new(Semaphore::new(4)),
            dummy_hash,
            attempts: Mutex::new(AttemptBudget::default()),
            revoked: Mutex::new(HashMap::new()),
            captchas: Captchas::default(),
            admins,
            admin_tokens: Mutex::new(HashMap::new()),
            admin_failures: Mutex::new(HashMap::new()),
        })))
    }

    pub fn store(&self) -> &Store {
        &self.0.store
    }

    pub fn charge_attempt(&self, ip: IpAddr) -> Result<(), WireError> {
        let now = Instant::now();
        let mut budget = self.0.attempts.lock().expect("auth budget lock");
        budget
            .all
            .retain(|time| now.duration_since(*time) < Duration::from_secs(60));
        budget.ips.retain(|_, times| {
            times.retain(|time| now.duration_since(*time) < Duration::from_secs(60));
            !times.is_empty()
        });
        if budget.all.len() >= 100 || budget.ips.get(&ip).is_some_and(|times| times.len() >= 10) {
            return Err(WireError::new(
                "rate_limited",
                "Credential attempt limit exceeded; retry in one minute",
            ));
        }
        budget.all.push_back(now);
        budget.ips.entry(ip).or_default().push_back(now);
        Ok(())
    }

    pub(crate) async fn hash(&self, value: String) -> Result<String, WireError> {
        let permit = self
            .0
            .hash_slots
            .clone()
            .try_acquire_owned()
            .map_err(|_| WireError::new("auth_busy", "Password workers are busy"))?;
        tokio::task::spawn_blocking(move || {
            let _permit = permit;
            argon()
                .hash_password(value.as_bytes())
                .map(|hash| hash.to_string())
        })
        .await
        .map_err(|_| WireError::new("auth_unavailable", "Password worker failed"))?
        .map_err(|_| WireError::new("auth_unavailable", "Password hashing failed"))
    }

    async fn verify(&self, value: String, hash: String) -> Result<bool, WireError> {
        let permit = self
            .0
            .hash_slots
            .clone()
            .try_acquire_owned()
            .map_err(|_| WireError::new("auth_busy", "Password workers are busy"))?;
        tokio::task::spawn_blocking(move || {
            let _permit = permit;
            argon()
                .verify_password(value.as_bytes(), hash.as_str())
                .is_ok()
        })
        .await
        .map_err(|_| WireError::new("auth_unavailable", "Password worker failed"))
    }

    pub async fn register(&self, request: Register) -> Result<SessionResponse, WireError> {
        let username = username(&request.username)?;
        password(&request.password, true)?;
        let name = request.display_name.unwrap_or_else(|| username.clone());
        validate_name(&name, 24)?;
        let hash = self.hash(request.password).await?;
        let id = Uuid::new_v4();
        let mut tx = self.0.store.pool.begin().await.map_err(database_error)?;
        sqlx::query("INSERT INTO accounts (user_id,username,password_hash,display_name) VALUES ($1,$2,$3,$4)")
            .bind(id).bind(username).bind(hash).bind(name).execute(&mut *tx).await.map_err(|error| {
                if error.as_database_error().is_some_and(|e| e.is_unique_violation()) { WireError::new("username_taken", "Username is unavailable") } else { database_error(error) }
            })?;
        let access_token = token()?;
        let expires_at = Utc::now() + chrono::Duration::seconds(SESSION_SECONDS);
        sqlx::query(
            "INSERT INTO sessions (session_id,user_id,token_hash,expires_at) VALUES ($1,$2,$3,$4)",
        )
        .bind(Uuid::new_v4())
        .bind(id)
        .bind(token_hash(&access_token)?)
        .bind(expires_at)
        .execute(&mut *tx)
        .await
        .map_err(database_error)?;
        tx.commit().await.map_err(database_error)?;
        Ok(SessionResponse {
            access_token,
            token_type: "Bearer",
            expires_at,
            profile: self.0.store.profile(id).await?,
        })
    }

    pub async fn login(&self, request: Login) -> Result<SessionResponse, WireError> {
        let username = username(&request.username)?;
        password(&request.password, false)?;
        let row = sqlx::query("SELECT user_id,password_hash FROM accounts WHERE username=$1")
            .bind(username)
            .fetch_optional(&self.0.store.pool)
            .await
            .map_err(database_error)?;
        let hash = row
            .as_ref()
            .map(|r| r.get("password_hash"))
            .unwrap_or_else(|| self.0.dummy_hash.clone());
        let valid = self.verify(request.password, hash.clone()).await?;
        if !valid || row.is_none() {
            return Err(WireError::new(
                "invalid_credentials",
                "Invalid username or password",
            ));
        }
        let id: Uuid = row.unwrap().get("user_id");
        let access_token = token()?;
        let expires_at = Utc::now() + chrono::Duration::seconds(SESSION_SECONDS);
        // Lock the account row, so password changes and new sessions have a defined order.
        let mut tx = self.0.store.pool.begin().await.map_err(database_error)?;
        let current: String = sqlx::query_scalar(
            "SELECT password_hash FROM accounts WHERE user_id=$1 AND NOT disabled FOR UPDATE",
        )
        .bind(id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(database_error)?
        .ok_or(WireError::new(
            "invalid_credentials",
            "Invalid username or password",
        ))?;
        if current != hash {
            return Err(WireError::new(
                "invalid_credentials",
                "Invalid username or password",
            ));
        }
        sqlx::query(
            "INSERT INTO sessions (session_id,user_id,token_hash,expires_at) VALUES ($1,$2,$3,$4)",
        )
        .bind(Uuid::new_v4())
        .bind(id)
        .bind(token_hash(&access_token)?)
        .bind(expires_at)
        .execute(&mut *tx)
        .await
        .map_err(database_error)?;
        tx.commit().await.map_err(database_error)?;
        Ok(SessionResponse {
            access_token,
            token_type: "Bearer",
            expires_at,
            profile: self.0.store.profile(id).await?,
        })
    }

    pub async fn session(&self, bearer: &str) -> Result<AccountSession, WireError> {
        let row = sqlx::query("SELECT session_id,user_id,expires_at FROM sessions WHERE token_hash=$1 AND revoked_at IS NULL AND expires_at>now() AND EXISTS(SELECT 1 FROM accounts a WHERE a.user_id=sessions.user_id AND NOT a.disabled)")
            .bind(token_hash(bearer)?).fetch_optional(&self.0.store.pool).await.map_err(database_error)?.ok_or_else(unauthorized)?;
        Ok(AccountSession {
            session_id: row.get("session_id"),
            user_id: row.get("user_id"),
            expires_at: row.get("expires_at"),
        })
    }

    pub async fn session_valid(&self, session: &AccountSession) -> Result<bool, WireError> {
        sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM sessions WHERE session_id=$1 AND user_id=$2 AND revoked_at IS NULL AND expires_at>now() AND EXISTS(SELECT 1 FROM accounts a WHERE a.user_id=sessions.user_id AND NOT a.disabled))")
            .bind(session.session_id).bind(session.user_id).fetch_one(&self.0.store.pool).await.map_err(database_error)
    }

    pub(crate) fn signal_revoked(&self, ids: &[Uuid]) {
        let mut subscriptions = self.0.revoked.lock().expect("revocation lock");
        for id in ids {
            if let Some(signal) = subscriptions.remove(id) {
                signal.send_replace(true);
            }
        }
        subscriptions.retain(|_, signal| signal.receiver_count() > 0);
    }

    pub async fn logout(&self, session: &AccountSession, all: bool) -> Result<(), WireError> {
        let ids: Vec<Uuid> = if all {
            sqlx::query_scalar("UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL RETURNING session_id")
                .bind(session.user_id).fetch_all(&self.0.store.pool).await.map_err(database_error)?
        } else {
            sqlx::query_scalar("UPDATE sessions SET revoked_at=now() WHERE session_id=$1 AND revoked_at IS NULL RETURNING session_id")
                .bind(session.session_id).fetch_all(&self.0.store.pool).await.map_err(database_error)?
        };
        self.signal_revoked(&ids);
        Ok(())
    }

    pub async fn ticket(&self, session: &AccountSession) -> Result<TicketResponse, WireError> {
        let value = token()?;
        let expires_at = Utc::now() + chrono::Duration::seconds(30);
        // Remove expired secrets on the issuing path, keeping the short-lived table bounded.
        let mut tx = self.0.store.pool.begin().await.map_err(database_error)?;
        let valid = sqlx::query("SELECT session_id FROM sessions WHERE session_id=$1 AND revoked_at IS NULL AND expires_at>now() FOR UPDATE")
            .bind(session.session_id).fetch_optional(&mut *tx).await.map_err(database_error)?.is_some();
        if !valid {
            return Err(unauthorized());
        }
        sqlx::query("DELETE FROM ws_tickets WHERE expires_at<=now()")
            .execute(&mut *tx)
            .await
            .map_err(database_error)?;
        let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM ws_tickets WHERE session_id=$1")
            .bind(session.session_id)
            .fetch_one(&mut *tx)
            .await
            .map_err(database_error)?;
        if count >= 4 {
            return Err(WireError::new(
                "rate_limited",
                "At most four unused tickets per session",
            ));
        }
        sqlx::query("INSERT INTO ws_tickets (token_hash,session_id,expires_at) VALUES ($1,$2,$3)")
            .bind(token_hash(&value)?)
            .bind(session.session_id)
            .bind(expires_at)
            .execute(&mut *tx)
            .await
            .map_err(database_error)?;
        tx.commit().await.map_err(database_error)?;
        Ok(TicketResponse {
            ticket: value,
            expires_at,
        })
    }

    pub async fn consume_ticket(&self, ticket: &str) -> Result<SocketAccount, WireError> {
        let row = sqlx::query("DELETE FROM ws_tickets t USING sessions s WHERE t.token_hash=$1 AND t.session_id=s.session_id AND t.expires_at>now() AND s.revoked_at IS NULL AND s.expires_at>now() RETURNING s.session_id,s.user_id,s.expires_at")
            .bind(token_hash(ticket)?).fetch_optional(&self.0.store.pool).await.map_err(database_error)?.ok_or_else(unauthorized)?;
        let session = AccountSession {
            session_id: row.get("session_id"),
            user_id: row.get("user_id"),
            expires_at: row.get("expires_at"),
        };
        let profile = self.0.store.profile(session.user_id).await?;
        let equipped_skin = self.0.store.economy(session.user_id).await?.equipped_skin;
        let revoked = {
            let mut signals = self.0.revoked.lock().expect("revocation lock");
            signals.retain(|_, signal| signal.receiver_count() > 0);
            signals
                .entry(session.session_id)
                .or_insert_with(|| watch::channel(false).0)
                .subscribe()
        };
        // Cover revocation between ticket consumption and subscription.
        if !self.session_valid(&session).await? {
            return Err(unauthorized());
        }
        Ok(SocketAccount {
            session,
            profile,
            revoked,
            equipped_skin,
        })
    }

    pub async fn patch_profile(&self, id: Uuid, patch: ProfilePatch) -> Result<Profile, WireError> {
        if patch.display_name.is_none() && patch.bio.is_none() && patch.avatar_color.is_none() {
            return Err(WireError::new("invalid_request", "Profile patch is empty"));
        }
        if let Some(name) = &patch.display_name {
            validate_name(name, 24)?;
        }
        if let Some(bio) = &patch.bio
            && (bio.chars().count() > 160 || bio.chars().any(char::is_control))
        {
            return Err(WireError::new(
                "invalid_request",
                "bio must be at most 160 characters without controls",
            ));
        }
        if let Some(color) = &patch.avatar_color
            && (color.len() != 7
                || !color.starts_with('#')
                || !color.as_bytes()[1..].iter().all(u8::is_ascii_hexdigit))
        {
            return Err(WireError::new(
                "invalid_request",
                "avatar_color must be #RRGGBB",
            ));
        }
        sqlx::query("UPDATE accounts SET display_name=COALESCE($2,display_name),bio=COALESCE($3,bio),avatar_color=COALESCE($4,avatar_color),updated_at=now() WHERE user_id=$1")
            .bind(id).bind(patch.display_name).bind(patch.bio).bind(patch.avatar_color).execute(&self.0.store.pool).await.map_err(database_error)?;
        self.0.store.profile(id).await
    }

    pub async fn change_password(
        &self,
        session: &AccountSession,
        request: ChangePassword,
    ) -> Result<(), WireError> {
        password(&request.current_password, false)?;
        password(&request.new_password, true)?;
        let old: String = sqlx::query_scalar("SELECT password_hash FROM accounts WHERE user_id=$1")
            .bind(session.user_id)
            .fetch_one(&self.0.store.pool)
            .await
            .map_err(database_error)?;
        if !self.verify(request.current_password, old.clone()).await? {
            return Err(WireError::new(
                "invalid_credentials",
                "Invalid username or password",
            ));
        }
        let hash = self.hash(request.new_password).await?;
        let mut tx = self.0.store.pool.begin().await.map_err(database_error)?;
        let updated = sqlx::query("UPDATE accounts SET password_hash=$2,updated_at=now() WHERE user_id=$1 AND password_hash=$3")
            .bind(session.user_id).bind(hash).bind(old).execute(&mut *tx).await.map_err(database_error)?;
        if updated.rows_affected() != 1 {
            return Err(WireError::new(
                "invalid_credentials",
                "Credentials changed; sign in again",
            ));
        }
        let ids: Vec<Uuid> = sqlx::query_scalar("UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL RETURNING session_id")
            .bind(session.user_id).fetch_all(&mut *tx).await.map_err(database_error)?;
        tx.commit().await.map_err(database_error)?;
        self.signal_revoked(&ids);
        Ok(())
    }

    pub fn issue_captcha(&self) -> Result<Challenge, WireError> {
        self.0.captchas.issue()
    }

    pub fn verify_captcha(&self, id: &str, answer: &str) -> Result<(), WireError> {
        self.0.captchas.verify(id, answer)
    }

    /// Verrouille un identifiant après trop d'échecs récents.
    fn admin_locked(&self, key: &str) -> Result<(), WireError> {
        let now = Instant::now();
        let window = Duration::from_secs(ADMIN_LOCK_SECONDS);
        let mut failures = self.0.admin_failures.lock().expect("admin failure lock");
        if let Some(times) = failures.get_mut(key) {
            times.retain(|time| now.duration_since(*time) < window);
            if times.len() >= ADMIN_MAX_FAILURES {
                return Err(WireError::new(
                    "rate_limited",
                    "Too many failed admin attempts; retry in 15 minutes",
                ));
            }
        }
        Ok(())
    }

    fn admin_failed(&self, key: &str) {
        let now = Instant::now();
        let mut failures = self.0.admin_failures.lock().expect("admin failure lock");
        failures.entry(key.to_owned()).or_default().push_back(now);
    }

    /// Échange identifiant + mot de passe administrateur contre un jeton opaque gardé en mémoire
    /// (1 h au plus, 15 min d'inactivité). Une vérification Argon2 a toujours lieu, même pour un
    /// identifiant inconnu, et les échecs verrouillent l'identifiant.
    pub async fn admin_login(
        &self,
        username: &str,
        password: &str,
        ip: IpAddr,
    ) -> Result<(String, DateTime<Utc>), WireError> {
        if self.0.admins.is_empty() {
            return Err(WireError::new(
                "admin_unavailable",
                "Admin dashboard is not configured",
            ));
        }
        let name = username.trim().to_ascii_lowercase();
        let account = self.0.admins.iter().find(|account| account.name == name);
        let key = account.map_or_else(|| "*".to_owned(), |account| account.name.clone());
        self.admin_locked(&key)?;
        let denied = || WireError::new("admin_denied", "Invalid admin credentials");
        if name.len() > 32 || password.is_empty() || password.len() > 256 {
            self.admin_failed(&key);
            return Err(denied());
        }
        let hash =
            account.map_or_else(|| self.0.dummy_hash.clone(), |account| account.hash.clone());
        let valid = self.verify(password.to_owned(), hash).await?;
        if !valid || account.is_none() {
            self.admin_failed(&key);
            tracing::warn!(admin = %name, %ip, "admin login refused");
            return Err(denied());
        }
        self.0
            .admin_failures
            .lock()
            .expect("admin failure lock")
            .remove(&key);
        let value = token()?;
        let now = Instant::now();
        let idle = Duration::from_secs(ADMIN_IDLE_SECONDS);
        let mut tokens = self.0.admin_tokens.lock().expect("admin token lock");
        tokens.retain(|_, entry| entry.expires > now && now.duration_since(entry.seen) < idle);
        if tokens.len() >= 8 {
            let oldest = tokens
                .iter()
                .min_by_key(|(_, entry)| entry.expires)
                .map(|(key, _)| key.clone());
            if let Some(oldest) = oldest {
                tokens.remove(&oldest);
            }
        }
        tokens.insert(
            token_hash(&value)?,
            AdminToken {
                name: name.clone(),
                expires: now + Duration::from_secs(ADMIN_SECONDS),
                seen: now,
            },
        );
        tracing::info!(admin = %name, %ip, "admin login");
        Ok((
            value,
            Utc::now() + chrono::Duration::seconds(ADMIN_SECONDS as i64),
        ))
    }

    /// Vérifie le jeton (durée de vie et inactivité) et renvoie l'identifiant de l'administrateur.
    pub fn admin_check(&self, bearer: &str) -> Result<String, WireError> {
        let denied = || WireError::new("admin_denied", "Admin session is invalid or expired");
        let hash = token_hash(bearer).map_err(|_| denied())?;
        let now = Instant::now();
        let idle = Duration::from_secs(ADMIN_IDLE_SECONDS);
        let mut tokens = self.0.admin_tokens.lock().expect("admin token lock");
        match tokens.get_mut(&hash) {
            Some(entry) if entry.expires > now && now.duration_since(entry.seen) < idle => {
                entry.seen = now;
                Ok(entry.name.clone())
            }
            _ => Err(denied()),
        }
    }

    pub fn admin_logout(&self, bearer: &str) {
        if let Ok(hash) = token_hash(bearer) {
            self.0
                .admin_tokens
                .lock()
                .expect("admin token lock")
                .remove(&hash);
        }
    }

    pub async fn admin_overview(&self) -> Result<serde_json::Value, WireError> {
        let row = sqlx::query(
            "SELECT (SELECT COUNT(*) FROM accounts) AS accounts, \
             (SELECT COUNT(*) FROM accounts WHERE created_at>now()-interval '24 hours') AS new_accounts, \
             (SELECT COUNT(*) FROM sessions WHERE revoked_at IS NULL AND expires_at>now()) AS sessions, \
             (SELECT COUNT(*) FROM match_results) AS matches",
        )
        .fetch_one(&self.0.store.pool)
        .await
        .map_err(database_error)?;
        Ok(serde_json::json!({
            "accounts": row.get::<i64, _>("accounts"),
            "new_accounts_24h": row.get::<i64, _>("new_accounts"),
            "active_sessions": row.get::<i64, _>("sessions"),
            "matches_played": row.get::<i64, _>("matches"),
        }))
    }

    pub async fn admin_accounts(&self) -> Result<serde_json::Value, WireError> {
        let rows = sqlx::query(
            "SELECT a.user_id,a.username,a.display_name,a.created_at, \
             (SELECT COUNT(*) FROM sessions s WHERE s.user_id=a.user_id AND s.revoked_at IS NULL AND s.expires_at>now()) AS sessions, \
             (SELECT COUNT(*) FROM match_participants p WHERE p.user_id=a.user_id) AS matches \
             FROM accounts a ORDER BY a.created_at DESC LIMIT 500",
        )
        .fetch_all(&self.0.store.pool)
        .await
        .map_err(database_error)?;
        Ok(serde_json::Value::Array(
            rows.iter()
                .map(|row| {
                    serde_json::json!({
                        "user_id": row.get::<Uuid, _>("user_id"),
                        "username": row.get::<String, _>("username"),
                        "display_name": row.get::<String, _>("display_name"),
                        "created_at": row.get::<DateTime<Utc>, _>("created_at"),
                        "active_sessions": row.get::<i64, _>("sessions"),
                        "matches": row.get::<i64, _>("matches"),
                    })
                })
                .collect(),
        ))
    }

    pub async fn admin_revoke_sessions(&self, id: Uuid) -> Result<(), WireError> {
        let ids: Vec<Uuid> = sqlx::query_scalar("UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL RETURNING session_id")
            .bind(id).fetch_all(&self.0.store.pool).await.map_err(database_error)?;
        self.signal_revoked(&ids);
        Ok(())
    }

    pub async fn admin_delete_account(&self, id: Uuid) -> Result<(), WireError> {
        let mut tx = self.0.store.pool.begin().await.map_err(database_error)?;
        let ids: Vec<Uuid> = sqlx::query_scalar("UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL RETURNING session_id")
            .bind(id).fetch_all(&mut *tx).await.map_err(database_error)?;
        let deleted = sqlx::query("DELETE FROM accounts WHERE user_id=$1")
            .bind(id)
            .execute(&mut *tx)
            .await
            .map_err(database_error)?;
        if deleted.rows_affected() != 1 {
            return Err(WireError::new("not_found", "Account not found"));
        }
        tx.commit().await.map_err(database_error)?;
        self.signal_revoked(&ids);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test(start_paused = true)]
    async fn individual_admin_sessions_enforce_lockout_idle_expiry_and_revocation() {
        // Admin authentication is independent of PostgreSQL; this lazy pool is never used.
        let store = Store {
            pool: sqlx::postgres::PgPoolOptions::new()
                .connect_lazy("postgresql://localhost/admin_test")
                .unwrap(),
        };
        let hash = argon()
            .hash_password(b"A test administrator password 42")
            .unwrap()
            .to_string();
        let auth = Auth::with_admins(store, parse_admins(&format!("operator:{hash}")))
            .await
            .unwrap();
        let ip = "127.0.0.1".parse().unwrap();
        for _ in 0..5 {
            assert_eq!(
                auth.admin_login("operator", "wrong", ip)
                    .await
                    .unwrap_err()
                    .code,
                "admin_denied"
            );
        }
        assert_eq!(
            auth.admin_login("operator", "A test administrator password 42", ip)
                .await
                .unwrap_err()
                .code,
            "rate_limited"
        );
        tokio::time::advance(Duration::from_secs(ADMIN_LOCK_SECONDS + 1)).await;
        let (token, _) = auth
            .admin_login("operator", "A test administrator password 42", ip)
            .await
            .unwrap();
        assert_eq!(auth.admin_check(&token).unwrap(), "operator");
        assert!(auth.admin_check(&super::token().unwrap()).is_err());
        tokio::time::advance(Duration::from_secs(ADMIN_IDLE_SECONDS + 1)).await;
        assert!(auth.admin_check(&token).is_err());
        let (token, _) = auth
            .admin_login("operator", "A test administrator password 42", ip)
            .await
            .unwrap();
        auth.admin_logout(&token);
        assert!(auth.admin_check(&token).is_err());
        let (token, _) = auth
            .admin_login("operator", "A test administrator password 42", ip)
            .await
            .unwrap();
        tokio::time::advance(Duration::from_secs(ADMIN_SECONDS + 1)).await;
        assert!(auth.admin_check(&token).is_err());
    }

    #[test]
    fn validation_preserves_passwords_and_normalizes_only_usernames() {
        assert_eq!(username("Player_42").unwrap(), "player_42");
        for value in ["xx", " name", "équipe", "name-1"] {
            assert!(username(value).is_err());
        }
        assert!(password("long password with spaces", true).is_ok());
        assert!(password("short", true).is_err());
        assert!(password(&"é".repeat(65), true).is_err());
        let a = token().unwrap();
        let b = token().unwrap();
        assert_ne!(a, b);
        assert_eq!(token_hash(&a).unwrap().len(), 32);
        assert!(token_hash("forged").is_err());
    }
}
