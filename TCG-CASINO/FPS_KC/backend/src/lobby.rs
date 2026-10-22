use std::{
    collections::BTreeMap,
    net::IpAddr,
    sync::{
        Arc, Mutex, Weak,
        atomic::{AtomicBool, Ordering},
    },
    time::Duration,
};

use tokio::{
    sync::{Semaphore, watch},
    task::JoinHandle,
    time::{Instant, MissedTickBehavior},
};
use uuid::Uuid;

use crate::{
    auth::{Auth, SocketAccount},
    config::Config,
    domain::{
        CreateMatch, MatchInfo, ServerEvent, ServerMessage, Snapshot, WireError, validate_name,
    },
    game::{CreateGame, Envelope, GameEvent, MIN_PLAYERS, MatchInfoV2, Mode, Settings, SnapshotV2},
    maps,
    persistence::{ParticipantIdentity, StoredResult},
    simulation::World,
};

#[derive(Clone)]
pub struct AppState(Arc<Inner>);

struct Inner {
    config: Config,
    rooms: Mutex<BTreeMap<Uuid, Arc<Room>>>,
    creation_budget: Mutex<CreationBudget>,
    connections: Arc<Semaphore>,
    ip_connections: Mutex<BTreeMap<IpAddr, Weak<Semaphore>>>,
    shutdown: watch::Sender<bool>,
    auth: Option<Auth>,
}

pub struct Room {
    pub closed: watch::Sender<bool>,
    practice_owner: Option<Uuid>,
    pub id: Uuid,
    pub protocol_version: u16,
    name: String,
    /// `None` : aucune limite de joueurs (parties v2).
    capacity: Option<u8>,
    tick_hz: u32,
    snapshot_hz: u32,
    pub world: Mutex<World>,
    snapshots: watch::Sender<Option<Arc<str>>>,
    task: Mutex<Option<JoinHandle<()>>>,
    identities: Mutex<BTreeMap<Uuid, ParticipantIdentity>>,
    started_at: Mutex<Option<chrono::DateTime<chrono::Utc>>>,
    save_task: Mutex<Option<JoinHandle<()>>>,
    result_saved: AtomicBool,
}

/// A membership is a cleanup guard: every exit path removes the player.
pub struct Membership {
    pub room: Arc<Room>,
    pub player_id: Uuid,
    pub snapshots: watch::Receiver<Option<Arc<str>>>,
}

impl Drop for Membership {
    fn drop(&mut self) {
        let mut world = self.room.world.lock().expect("world lock poisoned");
        world.leave(self.player_id);
        if world.game().is_some_and(|g| {
            matches!(
                g.phase,
                crate::game::Phase::Waiting | crate::game::Phase::Countdown
            )
        }) {
            self.room
                .identities
                .lock()
                .expect("identity lock")
                .remove(&self.player_id);
        }
        drop(world);
        tracing::info!(match_id = %self.room.id, player_id = %self.player_id, "player left");
    }
}

struct CreationBudget {
    tokens: f64,
    updated: Instant,
}

impl AppState {
    pub fn new(config: Config) -> Result<Self, String> {
        config.validate()?;
        let (shutdown, _) = watch::channel(false);
        let connections = Arc::new(Semaphore::new(config.max_connections));
        Ok(Self(Arc::new(Inner {
            config,
            rooms: Mutex::new(BTreeMap::new()),
            creation_budget: Mutex::new(CreationBudget {
                tokens: 20.0,
                updated: Instant::now(),
            }),
            connections,
            ip_connections: Mutex::new(BTreeMap::new()),
            shutdown,
            auth: None,
        })))
    }

    pub fn with_auth(config: Config, auth: Auth) -> Result<Self, String> {
        let mut state = Self::new(config)?;
        Arc::get_mut(&mut state.0)
            .expect("new state has one owner")
            .auth = Some(auth);
        Ok(state)
    }

    pub fn auth(&self) -> Option<&Auth> {
        self.0.auth.as_ref()
    }
    pub fn account_required(&self) -> bool {
        self.config().require_auth_for_v2
    }

    pub fn config(&self) -> &Config {
        &self.0.config
    }
    pub fn is_shutting_down(&self) -> bool {
        *self.0.shutdown.borrow()
    }
    pub fn shutdown_signal(&self) -> watch::Receiver<bool> {
        self.0.shutdown.subscribe()
    }
    pub fn connections(&self) -> Arc<Semaphore> {
        Arc::clone(&self.0.connections)
    }

    pub fn reserve_ip_connection(
        &self,
        ip: IpAddr,
    ) -> Result<tokio::sync::OwnedSemaphorePermit, WireError> {
        let mut peers = self.0.ip_connections.lock().expect("IP connection lock");
        peers.retain(|_, semaphore| semaphore.strong_count() > 0);
        let semaphore = peers.get(&ip).and_then(Weak::upgrade).unwrap_or_else(|| {
            let semaphore = Arc::new(Semaphore::new(self.config().max_connections_per_ip));
            peers.insert(ip, Arc::downgrade(&semaphore));
            semaphore
        });
        semaphore
            .try_acquire_owned()
            .map_err(|_| WireError::new("capacity_reached", "Connection limit for this IP reached"))
    }

    pub fn create_match(&self, request: CreateMatch) -> Result<MatchInfo, WireError> {
        if !(2..=16).contains(&request.max_players) {
            return Err(WireError::new(
                "invalid_request",
                "max_players must be in 2..=16",
            ));
        }
        Ok(self
            .create_room(request.name, Some(request.max_players), None, None, None)?
            .info())
    }

    pub fn create_game(&self, request: CreateGame) -> Result<MatchInfoV2, WireError> {
        self.create_game_kind(request, None)
    }

    pub(crate) fn create_practice(
        &self,
        request: CreateGame,
        owner: Uuid,
    ) -> Result<MatchInfoV2, WireError> {
        self.create_game_kind(request, Some(owner))
    }

    fn create_game_kind(
        &self,
        request: CreateGame,
        owner: Option<Uuid>,
    ) -> Result<MatchInfoV2, WireError> {
        let settings = request.settings();
        settings.validate()?;
        if settings.mode == Mode::BattleRoyale {
            return Err(WireError::new(
                "invalid_request",
                "Battle royale is no longer available",
            ));
        }
        let map = request
            .map_id
            .as_deref()
            .map(|id| {
                maps::by_id(id).ok_or(WireError::new(
                    "invalid_request",
                    "Unknown or unavailable map",
                ))
            })
            .transpose()?;
        let capacity = matches!(settings.mode, Mode::CaptureTheFlag | Mode::RedVsBlue)
            .then_some(settings.squad_size * 2);
        let room = self.create_room(
            request.name,
            if owner.is_some() { Some(1) } else { capacity },
            Some(settings),
            map,
            owner,
        )?;
        Ok(room.info_v2().expect("v2 room"))
    }

    fn create_room(
        &self,
        name: String,
        capacity: Option<u8>,
        settings: Option<Settings>,
        map: Option<&'static maps::MapGeom>,
        practice_owner: Option<Uuid>,
    ) -> Result<Arc<Room>, WireError> {
        validate_name(&name, 48)?;
        let mut rooms = self.0.rooms.lock().expect("registry lock poisoned");
        if self.is_shutting_down() {
            return Err(WireError::new("shutting_down", "Server is stopping"));
        }
        let mut budget = self.0.creation_budget.lock().expect("budget lock poisoned");
        let now = Instant::now();
        budget.tokens =
            (budget.tokens + now.duration_since(budget.updated).as_secs_f64() * 10.0).min(20.0);
        budget.updated = now;
        if budget.tokens < 1.0 {
            return Err(WireError::new(
                "rate_limited",
                "Match creation rate exceeded",
            ));
        }
        budget.tokens -= 1.0;
        if rooms.len() >= self.0.config.max_matches {
            return Err(WireError::new(
                "capacity_reached",
                "Maximum number of matches reached",
            ));
        }
        let id = Uuid::new_v4();
        let (snapshots, _) = watch::channel(None);
        let room = Arc::new(Room {
            closed: watch::channel(false).0,
            practice_owner,
            id,
            protocol_version: if settings.is_some() { 2 } else { 1 },
            name,
            capacity,
            tick_hz: self.0.config.tick_hz,
            snapshot_hz: self.0.config.snapshot_hz,
            world: Mutex::new(match settings {
                Some(settings) => {
                    let mut world = World::new_game(id, self.0.config.tick_hz, settings)
                        .with_map(map.unwrap_or_else(|| maps::for_match(id)));
                    if practice_owner.is_some() {
                        world.set_practice();
                    }
                    world
                }
                None => World::new(id, self.0.config.tick_hz),
            }),
            snapshots,
            task: Mutex::new(None),
            identities: Mutex::new(BTreeMap::new()),
            started_at: Mutex::new(None),
            save_task: Mutex::new(None),
            result_saved: AtomicBool::new(false),
        });
        rooms.insert(id, Arc::clone(&room));
        // Spawn while holding the registry lock so shutdown cannot miss this task.
        *room.task.lock().expect("task lock poisoned") =
            Some(tokio::spawn(run_match(self.clone(), Arc::clone(&room))));
        tracing::info!(match_id = %id, ?capacity, matches = rooms.len(), "match created");
        Ok(room)
    }

    pub fn list_matches(&self) -> Vec<MatchInfo> {
        self.0
            .rooms
            .lock()
            .expect("registry lock poisoned")
            .values()
            .filter(|room| room.protocol_version == 1)
            .map(|room| room.info())
            .collect()
    }

    pub fn get_match(&self, id: Uuid) -> Result<MatchInfo, WireError> {
        self.0
            .rooms
            .lock()
            .expect("registry lock poisoned")
            .get(&id)
            .filter(|room| room.protocol_version == 1)
            .map(|room| room.info())
            .ok_or(WireError::new("not_found", "Match not found"))
    }

    pub fn list_games(&self) -> Vec<MatchInfoV2> {
        self.0
            .rooms
            .lock()
            .expect("registry lock poisoned")
            .values()
            .filter(|room| room.practice_owner.is_none())
            .filter_map(|room| room.info_v2())
            .collect()
    }

    pub fn get_game(&self, id: Uuid) -> Result<MatchInfoV2, WireError> {
        self.0
            .rooms
            .lock()
            .expect("registry lock poisoned")
            .get(&id)
            .filter(|room| room.practice_owner.is_none())
            .and_then(|room| room.info_v2())
            .ok_or(WireError::new("not_found", "Match not found"))
    }

    pub(crate) fn control_games(&self) -> Vec<MatchInfoV2> {
        self.0
            .rooms
            .lock()
            .expect("registry lock")
            .values()
            .filter_map(|r| r.info_v2())
            .collect()
    }
    pub(crate) fn close_game(&self, id: Uuid) -> Result<(), WireError> {
        let room = self
            .0
            .rooms
            .lock()
            .expect("registry lock")
            .remove(&id)
            .ok_or(WireError::new("not_found", "Room not found"))?;
        room.closed.send_replace(true);
        Ok(())
    }
    pub(crate) fn practice_action(
        &self,
        id: Uuid,
        owner: Uuid,
        action: crate::game::PracticeAction,
    ) -> Result<(), WireError> {
        let rooms = self.0.rooms.lock().expect("registry lock");
        let room = rooms
            .get(&id)
            .filter(|r| r.practice_owner == Some(owner))
            .ok_or(WireError::new(
                "admin_required",
                "This private test belongs to another account",
            ))?;
        let mut world = room.world.lock().expect("world lock");
        let identities = room.identities.lock().expect("identity lock");
        let player = identities
            .iter()
            .find(|(_, i)| i.user_id == Some(owner))
            .map(|(id, _)| *id)
            .ok_or(WireError::new("not_joined", "Join the test first"))?;
        world.practice_action(player, action)
    }

    pub fn join_game(
        &self,
        match_id: Uuid,
        player_id: Uuid,
        name: String,
        team: Option<u8>,
    ) -> Result<(Membership, SnapshotV2), WireError> {
        self.join_game_as(match_id, player_id, name, team, None)
    }

    pub fn join_game_as(
        &self,
        match_id: Uuid,
        player_id: Uuid,
        name: String,
        team: Option<u8>,
        account: Option<&SocketAccount>,
    ) -> Result<(Membership, SnapshotV2), WireError> {
        if self.account_required() && account.is_none() {
            return Err(crate::auth::unauthorized());
        }
        if account.is_some_and(|account| {
            *account.revoked.borrow() || account.session.expires_at <= chrono::Utc::now()
        }) {
            return Err(crate::auth::unauthorized());
        }
        let name = account.map_or(name, |account| account.profile.display_name.clone());
        validate_name(&name, 24)?;
        let rooms = self.0.rooms.lock().expect("registry lock poisoned");
        if self.is_shutting_down() {
            return Err(WireError::new("shutting_down", "Server is stopping"));
        }
        let room = rooms
            .get(&match_id)
            .filter(|room| room.protocol_version == 2)
            .ok_or(WireError::new("not_found", "Match not found"))?;
        if *room.closed.borrow() {
            return Err(WireError::new("not_found", "Room is closed"));
        }
        if room.practice_owner.is_some_and(|owner| {
            !account.is_some_and(|a| a.session.user_id == owner && a.profile.is_admin)
        }) {
            return Err(WireError::new(
                "admin_required",
                "Private administrator test room",
            ));
        }
        let mut world = room.world.lock().expect("world lock poisoned");
        let mut identities = room.identities.lock().expect("identity lock");
        let user_id = account.map(|account| account.session.user_id);
        if user_id.is_some()
            && identities
                .values()
                .any(|identity| identity.user_id == user_id)
        {
            return Err(WireError::new(
                "account_already_joined",
                "Account already participated in this match",
            ));
        }
        let identity = ParticipantIdentity {
            user_id,
            display_name: name.clone(),
        };
        world.join_on_team(player_id, name, room.capacity, team)?;
        world.set_skin(
            player_id,
            account.map_or("scout", |a| a.equipped_skin.as_str()),
        );
        identities.insert(player_id, identity);
        let snapshot = world.snapshot_v2();
        let membership = Membership {
            room: Arc::clone(room),
            player_id,
            snapshots: room.snapshots.subscribe(),
        };
        tracing::info!(%match_id, %player_id, players = world.player_count(), "v2 player joined");
        Ok((membership, snapshot))
    }

    pub fn join(
        &self,
        match_id: Uuid,
        player_id: Uuid,
        name: String,
    ) -> Result<(Membership, Snapshot), WireError> {
        validate_name(&name, 24)?;
        let rooms = self.0.rooms.lock().expect("registry lock poisoned");
        if self.is_shutting_down() {
            return Err(WireError::new("shutting_down", "Server is stopping"));
        }
        let room = rooms
            .get(&match_id)
            .filter(|room| room.protocol_version == 1)
            .ok_or(WireError::new("not_found", "Match not found"))?;
        let mut world = room.world.lock().expect("world lock poisoned");
        world.join(player_id, name, room.capacity)?;
        let snapshot = world.snapshot();
        let membership = Membership {
            room: Arc::clone(room),
            player_id,
            snapshots: room.snapshots.subscribe(),
        };
        tracing::info!(%match_id, %player_id, players = world.player_count(), "player joined");
        Ok((membership, snapshot))
    }

    fn expire_if_empty(&self, room: &Room, now: Instant) -> bool {
        if room.save_task.lock().expect("save task lock").is_some()
            && !room.result_saved.load(Ordering::Acquire)
        {
            return false;
        }
        let mut rooms = self.0.rooms.lock().expect("registry lock poisoned");
        let world = room.world.lock().expect("world lock poisoned");
        if world.player_count() == 0
            && now.saturating_duration_since(world.empty_since) >= self.0.config.empty_match_ttl
        {
            rooms.remove(&room.id);
            tracing::info!(match_id = %room.id, "empty match expired");
            return true;
        }
        false
    }

    pub async fn shutdown(&self) {
        self.0.shutdown.send_replace(true);
        let rooms: Vec<_> = {
            let mut rooms = self.0.rooms.lock().expect("registry lock poisoned");
            let pending = rooms.values().cloned().collect();
            rooms.clear();
            pending
        };
        let tasks: Vec<_> = rooms
            .iter()
            .filter_map(|room| room.task.lock().expect("task lock poisoned").take())
            .collect();
        for task in tasks {
            if let Err(error) = task.await {
                tracing::error!(%error, "match task failed");
            }
        }
        // Simulation tasks can create their final save task just before observing shutdown.
        let saves: Vec<_> = rooms
            .iter()
            .filter_map(|room| room.save_task.lock().expect("save task lock").take())
            .collect();
        if tokio::time::timeout(
            Duration::from_secs(10),
            futures_util::future::join_all(saves),
        )
        .await
        .is_err()
        {
            tracing::error!("result flush did not complete before shutdown deadline");
        }
        if tokio::time::timeout(
            Duration::from_secs(5),
            self.0
                .connections
                .acquire_many(self.0.config.max_connections as u32),
        )
        .await
        .is_err()
        {
            tracing::warn!("connection shutdown deadline exceeded");
        }
    }
}

impl Room {
    fn info_v2(&self) -> Option<MatchInfoV2> {
        let world = self.world.lock().expect("world lock poisoned");
        let game = world.game()?;
        let mut base = self.info_from_world(&world);
        base.status = game.phase.as_str();
        Some(MatchInfoV2 {
            practice: self.practice_owner.is_some(),
            base,
            protocol_version: 2,
            settings: game.settings,
            map_id: game.map_id(),
            host_player_id: game.host_player_id,
        })
    }

    fn info(&self) -> MatchInfo {
        self.info_from_world(&self.world.lock().expect("world lock poisoned"))
    }

    fn info_from_world(&self, world: &World) -> MatchInfo {
        MatchInfo {
            match_id: self.id,
            name: self.name.clone(),
            max_players: self.capacity,
            min_players: if self.practice_owner.is_some() {
                1
            } else {
                MIN_PLAYERS
            },
            player_count: world.player_count(),
            status: "active",
            tick_hz: self.tick_hz,
            snapshot_hz: self.snapshot_hz,
        }
    }
}

async fn run_match(state: AppState, room: Arc<Room>) {
    let tick_period = Duration::from_secs_f64(1.0 / f64::from(room.tick_hz));
    let mut ticks = tokio::time::interval_at(Instant::now() + tick_period, tick_period);
    let snapshot_period = Duration::from_secs_f64(1.0 / f64::from(room.snapshot_hz));
    let mut snapshots = tokio::time::interval_at(Instant::now() + snapshot_period, snapshot_period);
    ticks.set_missed_tick_behavior(MissedTickBehavior::Skip);
    snapshots.set_missed_tick_behavior(MissedTickBehavior::Skip);
    let mut shutdown = state.shutdown_signal();
    let mut closed = room.closed.subscribe();
    let mut samples = 0_u64;
    let mut total_us = 0_u128;
    let mut max_us = 0_u128;
    let mut overruns = 0_u64;
    loop {
        if *shutdown.borrow() || *closed.borrow() {
            break;
        }
        tokio::select! {
            _ = shutdown.changed() => break,
            _ = closed.changed() => break,
            _ = ticks.tick() => {
                let started = Instant::now();
                room.world.lock().expect("world lock poisoned").step(started);
                if let Some(auth) = state.auth() {
                    let record = {
                        let world = room.world.lock().expect("world lock poisoned");
                        if let Some(game) = world.game() {
                            let mut started_at = room.started_at.lock().expect("start time lock");
                            if matches!(game.phase, crate::game::Phase::Running | crate::game::Phase::Finished) && started_at.is_none() {
                                *started_at = Some(chrono::Utc::now());
                            }
                            if !game.practice && game.phase == crate::game::Phase::Finished && room.save_task.lock().expect("save task lock").is_none() {
                                Some(StoredResult::from_game(room.id, &world.snapshot_v2().game, &room.identities.lock().expect("identity lock"), started_at.expect("started game")))
                            } else { None }
                        } else { None }
                    };
                    if let Some(record) = record {
                        let store = auth.store().clone();
                        let recording_room = Arc::clone(&room);
                        let mut stop = state.shutdown_signal();
                        *room.save_task.lock().expect("save task lock") = Some(tokio::spawn(async move {
                            loop {
                                if matches!(tokio::time::timeout(Duration::from_secs(5), store.save_result(&record)).await, Ok(Ok(()))) {
                                    recording_room.result_saved.store(true, Ordering::Release);
                                    tracing::info!(match_id = %record.match_id, "match result persisted");
                                    break;
                                }
                                tracing::warn!(match_id = %record.match_id, "match result awaiting database retry");
                                if *stop.borrow() { tracing::error!(match_id = %record.match_id, "uncommitted result lost on shutdown while database unavailable"); break; }
                                tokio::select! { _ = tokio::time::sleep(Duration::from_secs(1)) => {}, _ = stop.changed() => {} }
                            }
                        }));
                    }
                }
                let elapsed = started.elapsed();
                samples += 1;
                total_us += elapsed.as_micros();
                max_us = max_us.max(elapsed.as_micros());
                if elapsed > tick_period { overruns += 1; }
                if samples >= u64::from(room.tick_hz) * 10 {
                    tracing::info!(match_id = %room.id, mean_tick_us = total_us / u128::from(samples), max_tick_us = max_us, overruns,
                        players = room.world.lock().expect("world lock poisoned").player_count(), "simulation sample");
                    samples = 0; total_us = 0; max_us = 0; overruns = 0;
                }
                if state.expire_if_empty(&room, started) { break; }
            },
            _ = snapshots.tick() => {
                if room.snapshots.receiver_count() == 0 { continue; }
                let started = Instant::now();
                // Publish under the same short lock used by join/leave: a subscriber
                // must never receive a pre-join snapshot after its joined response.
                let world = room.world.lock().expect("world lock poisoned");
                // One serialization per match, shared by all socket writers.
                let json = if room.protocol_version == 2 {
                    serde_json::to_string(&Envelope { protocol_version: 2, event: GameEvent::Snapshot { snapshot: world.snapshot_v2() } })
                } else {
                    serde_json::to_string(&ServerMessage::new(ServerEvent::Snapshot { snapshot: world.snapshot() }))
                };
                match json {
                    Ok(json) => {
                        tracing::trace!(match_id = %room.id, bytes = json.len(), build_us = started.elapsed().as_micros(), "snapshot built");
                        room.snapshots.send_replace(Some(Arc::from(json)));
                    },
                    Err(error) => tracing::error!(%error, "snapshot serialization failed"),
                }
                drop(world);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn per_ip_connection_permits_are_bounded_and_released() {
        let state = AppState::new(Config {
            max_connections_per_ip: 1,
            ..Config::default()
        })
        .unwrap();
        let ip = IpAddr::from([192, 0, 2, 1]);
        let permit = state.reserve_ip_connection(ip).unwrap();
        assert_eq!(
            state.reserve_ip_connection(ip).unwrap_err().code,
            "capacity_reached"
        );
        let other = state
            .reserve_ip_connection(IpAddr::from([192, 0, 2, 2]))
            .unwrap();
        drop(permit);
        assert!(state.reserve_ip_connection(ip).is_ok());
        drop(other);
        state.shutdown().await;
    }

    fn request() -> CreateMatch {
        CreateMatch {
            name: "Arena".into(),
            max_players: 2,
        }
    }

    #[tokio::test(start_paused = true)]
    async fn capacity_cleanup_and_expiration() {
        let state = AppState::new(Config {
            max_matches: 1,
            empty_match_ttl: Duration::from_secs(1),
            ..Config::default()
        })
        .unwrap();
        let room = state.create_match(request()).unwrap();
        assert_eq!(
            state.create_match(request()).unwrap_err().code,
            "capacity_reached"
        );
        let (a, _) = state
            .join(room.match_id, Uuid::new_v4(), "A".into())
            .unwrap();
        let (b, _) = state
            .join(room.match_id, Uuid::new_v4(), "B".into())
            .unwrap();
        assert!(
            state
                .join(room.match_id, Uuid::new_v4(), "C".into())
                .is_err()
        );
        tokio::time::advance(Duration::from_secs(2)).await;
        tokio::task::yield_now().await;
        assert_eq!(state.get_match(room.match_id).unwrap().player_count, 2);
        drop(a);
        drop(b);
        assert_eq!(state.get_match(room.match_id).unwrap().player_count, 0);
        tokio::time::advance(Duration::from_secs(2)).await;
        tokio::task::yield_now().await;
        assert!(state.get_match(room.match_id).is_err());
        state.shutdown().await;
    }
}
