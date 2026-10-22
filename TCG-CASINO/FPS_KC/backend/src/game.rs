use std::collections::{BTreeMap, BTreeSet, VecDeque};

use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::{
    combat,
    domain::{MAX_SAFE_INTEGER, MatchInfo, Snapshot, Vector3, WireError},
    maps::MapGeom,
    simulation::Player,
};

/// Preparation delay after the host explicitly launches the match.
const COUNTDOWN_SECS: u64 = 15;
/// Nombre minimal de joueurs (de camps occupés) pour lancer le compte à rebours.
pub const MIN_PLAYERS: u8 = 2;

#[derive(Serialize)]
pub struct Envelope<T> {
    pub protocol_version: u16,
    #[serde(flatten)]
    pub event: T,
}

#[derive(Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum GameEvent {
    Authenticated {
        player_id: Uuid,
        user_id: Uuid,
        display_name: String,
    },
    Joined {
        player_id: Uuid,
        tick_hz: u32,
        snapshot_hz: u32,
        snapshot: SnapshotV2,
    },
    Snapshot {
        snapshot: SnapshotV2,
    },
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
pub enum ClientMessageV2 {
    Authenticate {
        protocol_version: u16,
        ticket: String,
    },
    Join {
        protocol_version: u16,
        match_id: Uuid,
        display_name: String,
        team_id: Option<u8>,
    },
    Input {
        protocol_version: u16,
        sequence: u64,
        move_x: f32,
        move_z: f32,
        jump: bool,
    },
    Leave {
        protocol_version: u16,
    },
    Ping {
        protocol_version: u16,
        nonce: u64,
    },
    Fire {
        protocol_version: u16,
        shot_sequence: u64,
        direction: Vector3,
        #[serde(default)]
        weapon: Option<combat::WeaponKind>,
        #[serde(default)]
        rarity: Option<combat::Rarity>,
    },
    Reload {
        protocol_version: u16,
    },
    StartMatch {
        protocol_version: u16,
    },
}

impl ClientMessageV2 {
    pub fn version(&self) -> u16 {
        match self {
            Self::Authenticate {
                protocol_version, ..
            }
            | Self::Join {
                protocol_version, ..
            }
            | Self::Input {
                protocol_version, ..
            }
            | Self::Leave { protocol_version }
            | Self::Ping {
                protocol_version, ..
            }
            | Self::Fire {
                protocol_version, ..
            }
            | Self::Reload { protocol_version }
            | Self::StartMatch { protocol_version } => *protocol_version,
        }
    }
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Mode {
    CaptureTheFlag,
    RedVsBlue,
    BattleRoyale,
    Deathmatch,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Settings {
    pub mode: Mode,
    pub squad_size: u8,
    #[serde(default = "two_teams")]
    pub team_count: u8,
}

fn two_teams() -> u8 {
    2
}

impl Settings {
    pub fn validate(&self) -> Result<(), WireError> {
        if !(1..=4).contains(&self.squad_size)
            || !(2..=8).contains(&self.team_count)
            || (matches!(self.mode, Mode::CaptureTheFlag | Mode::RedVsBlue) && self.team_count != 2)
        {
            return Err(WireError::new(
                "invalid_request",
                "squad_size must be 1..=4; team_count 2..=8, exactly 2 for CTF/red_vs_blue",
            ));
        }
        Ok(())
    }
    pub fn score_limit(self) -> Option<u16> {
        match self.mode {
            Mode::CaptureTheFlag => Some(3),
            Mode::RedVsBlue => Some(20),
            Mode::Deathmatch => Some(15),
            Mode::BattleRoyale => None,
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CreateGame {
    pub name: String,
    pub mode: Mode,
    pub squad_size: u8,
    #[serde(default = "two_teams")]
    pub team_count: u8,
    #[serde(default)]
    pub map_id: Option<String>,
}

impl CreateGame {
    pub fn settings(&self) -> Settings {
        Settings {
            mode: self.mode,
            squad_size: self.squad_size,
            team_count: self.team_count,
        }
    }
}

#[derive(Debug, Serialize)]
pub struct MatchInfoV2 {
    pub practice: bool,
    #[serde(flatten)]
    pub base: MatchInfo,
    pub protocol_version: u16,
    #[serde(flatten)]
    pub settings: Settings,
    pub map_id: Option<&'static str>,
    pub host_player_id: Option<Uuid>,
}

#[derive(Clone, Copy, Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Phase {
    Waiting,
    Countdown,
    Running,
    Finished,
}

impl Phase {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Waiting => "waiting",
            Self::Countdown => "countdown",
            Self::Running => "running",
            Self::Finished => "finished",
        }
    }
}

#[derive(Debug, Serialize)]
pub struct SnapshotV2 {
    #[serde(flatten)]
    pub state: Snapshot,
    pub game: GameSnapshot,
}

#[derive(Debug, Serialize)]
pub struct GameSnapshot {
    pub practice: bool,
    pub invulnerable: bool,
    #[serde(flatten)]
    pub settings: Settings,
    pub map_id: Option<&'static str>,
    pub host_player_id: Option<Uuid>,
    pub phase: Phase,
    pub countdown_ends_at_ms: Option<u64>,
    pub started_at_ms: Option<u64>,
    pub ends_at_ms: Option<u64>,
    pub score_limit: Option<u16>,
    pub teams: Vec<TeamSnapshot>,
    pub roster: Vec<RosterSnapshot>,
    pub flags: Vec<FlagSnapshot>,
    pub zone: Option<ZoneSnapshot>,
    pub result: Option<MatchResult>,
    pub recent_shots: Vec<ShotEvent>,
}

#[derive(Debug, Serialize)]
pub struct TeamSnapshot {
    pub team_id: u8,
    pub color: Option<&'static str>,
    pub score: u16,
    pub player_ids: Vec<Uuid>,
    pub alive_count: usize,
}

#[derive(Debug, Serialize)]
pub struct RosterSnapshot {
    pub player_id: Uuid,
    pub skin_id: String,
    pub team_id: u8,
    pub kills: u16,
    pub deaths: u16,
    pub connected: bool,
    pub alive: bool,
    pub respawn_at_ms: Option<u64>,
    pub reload_ends_at_ms: Option<u64>,
    pub last_processed_shot_sequence: u64,
}

#[derive(Clone, Copy, Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum FlagStatus {
    AtBase,
    Carried,
    Dropped,
}

#[derive(Debug, Serialize)]
pub struct FlagSnapshot {
    pub team_id: u8,
    pub status: FlagStatus,
    pub position: Vector3,
    pub carrier_id: Option<Uuid>,
    pub return_at_ms: Option<u64>,
}

#[derive(Debug, Serialize)]
pub struct ZoneSnapshot {
    pub center: Vector3,
    pub radius: f32,
    pub damage_per_second: u16,
}

#[derive(Clone, Copy, Debug, Serialize)]
pub struct MatchResult {
    pub winner_team_id: Option<u8>,
    pub reason: &'static str,
}

#[derive(Clone, Debug, Serialize)]
pub struct ShotEvent {
    pub shooter_id: Uuid,
    pub shot_sequence: u64,
    pub tick: u64,
    pub origin: Vector3,
    pub direction: Vector3,
    pub hit_player_id: Option<Uuid>,
    pub applied_damage: u16,
}

#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Fire {
    pub shot_sequence: u64,
    pub direction: Vector3,
    pub weapon: Option<combat::WeaponKind>,
    pub rarity: Option<combat::Rarity>,
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case", deny_unknown_fields)]
pub enum PracticeAction {
    Refill,
    Respawn,
    Teleport { spawn_index: u8 },
    Skin { skin_id: String },
    Invulnerable { enabled: bool },
    Damage { amount: u16 },
}

struct Combatant {
    team_id: u8,
    skin_id: String,
    kills: u16,
    deaths: u16,
    connected: bool,
    respawn_tick: Option<u64>,
    reload_tick: Option<u64>,
    next_shot_tick: u64,
    last_shot_sequence: u64,
    processed_shot_sequence: u64,
}

struct Flag {
    team_id: u8,
    base: Vector3,
    position: Vector3,
    carrier: Option<Uuid>,
    return_tick: Option<u64>,
}

impl Flag {
    fn new(team_id: u8) -> Self {
        Self {
            team_id,
            base: base_position(team_id),
            position: base_position(team_id),
            carrier: None,
            return_tick: None,
        }
    }
    fn reset(&mut self) {
        self.position = self.base;
        self.carrier = None;
        self.return_tick = None;
    }
}

pub struct Game {
    pub practice: bool,
    invulnerable: bool,
    pub settings: Settings,
    pub phase: Phase,
    pub host_player_id: Option<Uuid>,
    tick_hz: u32,
    countdown_tick: Option<u64>,
    start_tick: Option<u64>,
    finish_tick: Option<u64>,
    roster: BTreeMap<Uuid, Combatant>,
    scores: Vec<u16>,
    flags: Vec<Flag>,
    pending_shots: BTreeMap<Uuid, Fire>,
    shots: VecDeque<ShotEvent>,
    result: Option<MatchResult>,
    map: Option<&'static MapGeom>,
}

impl Game {
    pub fn new(settings: Settings, tick_hz: u32) -> Self {
        Self {
            practice: false,
            invulnerable: false,
            settings,
            phase: Phase::Waiting,
            host_player_id: None,
            tick_hz,
            countdown_tick: None,
            start_tick: None,
            finish_tick: None,
            roster: BTreeMap::new(),
            scores: vec![0; usize::from(settings.team_count)],
            flags: if settings.mode == Mode::CaptureTheFlag {
                vec![Flag::new(1), Flag::new(2)]
            } else {
                Vec::new()
            },
            pending_shots: BTreeMap::new(),
            shots: VecDeque::with_capacity(64),
            result: None,
            map: None,
        }
    }

    pub(crate) fn set_map(&mut self, map: &'static MapGeom) {
        self.map = Some(map);
        for flag in &mut self.flags {
            let [x, y, z] = map.team_spawn(flag.team_id, 0, self.settings.squad_size);
            flag.base = Vector3 { x, y, z };
            flag.reset();
        }
    }

    pub fn map_id(&self) -> Option<&'static str> {
        self.map.map(|map| map.id.as_str())
    }

    pub(crate) fn start_match(&mut self, player_id: Uuid, tick: u64) -> Result<(), WireError> {
        if self.host_player_id != Some(player_id) {
            return Err(WireError::new(
                "not_host",
                "Only the lobby host can start the match",
            ));
        }
        if self.phase != Phase::Waiting {
            return Err(WireError::new(
                "match_locked",
                "The match has already been launched",
            ));
        }
        if !self.can_start() {
            return Err(WireError::new(
                "not_enough_players",
                "At least two opposing teams must be present",
            ));
        }
        self.phase = Phase::Countdown;
        self.countdown_tick = Some(
            tick + if self.practice {
                u64::from(self.tick_hz)
            } else {
                COUNTDOWN_SECS * u64::from(self.tick_hz)
            },
        );
        Ok(())
    }

    pub fn assign(&mut self, id: Uuid, requested: Option<u8>) -> Result<Vector3, WireError> {
        if !matches!(self.phase, Phase::Waiting | Phase::Countdown) {
            return Err(WireError::new("match_locked", "Match has already started"));
        }
        if self.roster.contains_key(&id) {
            return Err(WireError::new(
                "already_joined",
                "Player is already present",
            ));
        }
        let counts: Vec<_> = (1..=self.settings.team_count)
            .map(|team| self.roster.values().filter(|p| p.team_id == team).count())
            .collect();
        // Fixed camps enforce the selected squad size. Deathmatch can open another squad.
        let fixed = matches!(self.settings.mode, Mode::CaptureTheFlag | Mode::RedVsBlue);
        let squad = usize::from(self.settings.squad_size);
        let team = if let Some(team) = requested {
            if team == 0 || team > self.settings.team_count {
                return Err(WireError::new("invalid_team", "Unknown team"));
            }
            team
        } else if let Some(team) = (1..=self.settings.team_count)
            .filter(|t| counts[usize::from(*t - 1)] < squad)
            .min_by_key(|t| (counts[usize::from(*t - 1)], *t))
        {
            team
        } else {
            if fixed {
                return Err(WireError::new("match_full", "Both teams are full"));
            }
            self.settings.team_count = self
                .settings
                .team_count
                .checked_add(1)
                .ok_or(WireError::new("match_full", "Match is full"))?;
            self.scores.push(0);
            self.settings.team_count
        };
        let slot = counts.get(usize::from(team - 1)).copied().unwrap_or(0);
        if slot >= squad {
            return Err(WireError::new("team_full", "Team is full"));
        }
        self.roster.insert(
            id,
            Combatant {
                team_id: team,
                skin_id: "scout".into(),
                kills: 0,
                deaths: 0,
                connected: true,
                respawn_tick: None,
                reload_tick: None,
                next_shot_tick: 0,
                last_shot_sequence: 0,
                processed_shot_sequence: 0,
            },
        );
        if self.host_player_id.is_none() {
            self.host_player_id = Some(id);
        }
        Ok(self.spawn(team, slot))
    }

    pub fn set_skin(&mut self, id: Uuid, skin: &str) {
        if let Some(actor) = self.roster.get_mut(&id) {
            actor.skin_id = skin.into();
        }
    }

    pub(crate) fn practice_action(
        &mut self,
        players: &mut BTreeMap<Uuid, Player>,
        id: Uuid,
        action: PracticeAction,
        tick: u64,
    ) -> Result<(), WireError> {
        if !self.practice || self.host_player_id != Some(id) {
            return Err(WireError::new(
                "admin_required",
                "Test tools require a private administrator practice room",
            ));
        }
        if self.phase != Phase::Running {
            return Err(WireError::new("not_running", "Launch the test first"));
        }
        let actor = self
            .roster
            .get(&id)
            .ok_or(WireError::new("not_joined", "Join the test first"))?;
        let spawn = self.spawn(actor.team_id, 0);
        match action {
            PracticeAction::Skin { skin_id } => {
                if !crate::economy::catalog()
                    .skins
                    .iter()
                    .any(|s| s.id == skin_id)
                {
                    return Err(WireError::new("invalid_request", "Unknown cosmetic"));
                }
                self.set_skin(id, &skin_id);
            }
            PracticeAction::Invulnerable { enabled } => {
                self.invulnerable = enabled;
            }
            PracticeAction::Refill => {
                players
                    .get_mut(&id)
                    .ok_or(WireError::new("not_joined", "Join the test first"))?
                    .snapshot
                    .ammo = 30;
                self.roster.get_mut(&id).unwrap().reload_tick = None;
            }
            PracticeAction::Respawn => {
                players
                    .get_mut(&id)
                    .ok_or(WireError::new("not_joined", "Join the test first"))?
                    .respawn(spawn);
                let actor = self.roster.get_mut(&id).unwrap();
                actor.respawn_tick = None;
                actor.reload_tick = None;
            }
            PracticeAction::Teleport { spawn_index } => {
                let map = self
                    .map
                    .ok_or(WireError::new("invalid_request", "This test has no map"))?;
                let [x, y, z] = *map
                    .spawns
                    .get(usize::from(spawn_index))
                    .ok_or(WireError::new("invalid_request", "Unknown spawn point"))?;
                let player = players
                    .get_mut(&id)
                    .ok_or(WireError::new("not_joined", "Join the test first"))?;
                let (hp, shield, ammo) = (
                    player.snapshot.health,
                    player.snapshot.shield,
                    player.snapshot.ammo,
                );
                player.respawn(Vector3 { x, y, z });
                player.snapshot.health = hp;
                player.snapshot.shield = shield;
                player.snapshot.ammo = ammo;
            }
            PracticeAction::Damage { amount } => {
                if amount == 0 || amount > 200 || self.invulnerable {
                    return Err(WireError::new(
                        "invalid_request",
                        "Disable invulnerability and choose damage in 1..200",
                    ));
                }
                let player = players
                    .get_mut(&id)
                    .ok_or(WireError::new("not_joined", "Join the test first"))?;
                let shield = player.snapshot.shield.min(amount);
                player.snapshot.shield -= shield;
                player.snapshot.health = player.snapshot.health.saturating_sub(amount - shield);
                if player.snapshot.health == 0 {
                    self.record_death(players, id, None, tick);
                }
            }
        }
        if self.invulnerable {
            let player = players.get_mut(&id).unwrap();
            player.snapshot.health = 100;
            player.snapshot.shield = 50;
        }
        Ok(())
    }

    /// The host may launch with incomplete squads, provided two opposing teams are present.
    fn can_start(&self) -> bool {
        if self.practice {
            return self.roster.values().any(|p| p.connected);
        }
        let occupied: BTreeSet<u8> = self.roster.values().map(|p| p.team_id).collect();
        occupied.len() >= usize::from(MIN_PLAYERS)
    }

    fn spawn(&self, team: u8, slot: usize) -> Vector3 {
        if let Some(map) = self.map {
            let [x, y, z] = map.team_spawn(team, slot, self.settings.squad_size);
            return Vector3 { x, y, z };
        }
        if matches!(self.settings.mode, Mode::CaptureTheFlag | Mode::RedVsBlue) {
            Vector3 {
                z: slot as f32 * 2.0 - f32::from(self.settings.squad_size - 1),
                ..base_position(team)
            }
        } else {
            let angle =
                f32::from(team - 1) * std::f32::consts::TAU / f32::from(self.settings.team_count);
            Vector3 {
                x: 30.0 * angle.cos(),
                y: 0.0,
                z: 30.0 * angle.sin() + slot as f32 * 2.0,
            }
        }
    }

    pub(crate) fn leave(&mut self, id: Uuid, position: Vector3, tick: u64) {
        self.drop_flags(id, position, tick);
        self.pending_shots.remove(&id);
        if matches!(self.phase, Phase::Waiting | Phase::Countdown) {
            self.roster.remove(&id);
            if !self.can_start() {
                self.phase = Phase::Waiting;
                self.countdown_tick = None;
            }
        } else if let Some(player) = self.roster.get_mut(&id) {
            player.connected = false;
            player.respawn_tick = None;
            player.reload_tick = None;
        }
        if self.host_player_id == Some(id) {
            self.host_player_id = self
                .roster
                .iter()
                .find(|(_, player)| player.connected)
                .map(|(id, _)| *id);
        }
    }

    fn validate_actor(&self, players: &BTreeMap<Uuid, Player>, id: Uuid) -> Result<(), WireError> {
        if self.phase != Phase::Running {
            return Err(WireError::new("not_running", "Match must be running"));
        }
        let player = players
            .get(&id)
            .ok_or(WireError::new("not_joined", "Join a match first"))?;
        if player.snapshot.health == 0 {
            return Err(WireError::new("player_eliminated", "Player is eliminated"));
        }
        Ok(())
    }

    pub(crate) fn queue_fire(
        &mut self,
        players: &BTreeMap<Uuid, Player>,
        id: Uuid,
        mut fire: Fire,
        tick: u64,
    ) -> Result<(), WireError> {
        self.validate_actor(players, id)?;
        fire.direction = combat::normalize_direction(fire.direction)?;
        let actor = self.roster.get_mut(&id).unwrap();
        if fire.shot_sequence == 0
            || fire.shot_sequence > MAX_SAFE_INTEGER
            || fire.shot_sequence <= actor.last_shot_sequence
        {
            return Err(WireError::new(
                "invalid_sequence",
                "shot_sequence must increase and be a positive safe integer",
            ));
        }
        if actor.reload_tick.is_some() {
            return Err(WireError::new("reloading", "Reload is in progress"));
        }
        if tick < actor.next_shot_tick || self.pending_shots.contains_key(&id) {
            return Err(WireError::new("cooldown", "Weapon is cooling down"));
        }
        if players[&id].snapshot.ammo == 0 {
            return Err(WireError::new("no_ammo", "Reload before firing"));
        }
        actor.last_shot_sequence = fire.shot_sequence;
        actor.next_shot_tick = tick + u64::from(self.tick_hz).div_ceil(5);
        self.pending_shots.insert(id, fire);
        Ok(())
    }

    pub(crate) fn reload(
        &mut self,
        players: &BTreeMap<Uuid, Player>,
        id: Uuid,
        tick: u64,
    ) -> Result<(), WireError> {
        self.validate_actor(players, id)?;
        let actor = self.roster.get_mut(&id).unwrap();
        if actor.reload_tick.is_some() || self.pending_shots.contains_key(&id) {
            return Err(WireError::new("reloading", "Weapon is busy"));
        }
        actor.reload_tick = Some(tick + u64::from(self.tick_hz) * 2);
        Ok(())
    }

    pub(crate) fn before_step(&mut self, players: &mut BTreeMap<Uuid, Player>, tick: u64) {
        if self.phase == Phase::Countdown && self.countdown_tick.is_some_and(|end| tick >= end) {
            self.phase = Phase::Running;
            self.start_tick = Some(tick);
            self.countdown_tick = None;
            for team in 1..=self.settings.team_count {
                for (slot, (id, _)) in self
                    .roster
                    .iter()
                    .filter(|(_, p)| p.team_id == team)
                    .enumerate()
                {
                    if let Some(player) = players.get_mut(id) {
                        player.respawn(self.spawn(team, slot));
                    }
                }
            }
        }
        if self.phase != Phase::Running {
            return;
        }
        let respawns: Vec<_> = self
            .roster
            .iter()
            .filter(|(_, p)| p.respawn_tick.is_some_and(|due| tick >= due))
            .map(|(id, p)| (*id, p.team_id))
            .collect();
        for (id, team) in respawns {
            let position = self.spawn(
                team,
                self.roster
                    .range(..id)
                    .filter(|(_, p)| p.team_id == team && p.connected)
                    .count(),
            );
            if let Some(player) = players.get_mut(&id) {
                player.respawn(position);
            }
            let actor = self.roster.get_mut(&id).unwrap();
            actor.respawn_tick = None;
            actor.reload_tick = None;
        }
        for (id, actor) in &mut self.roster {
            if actor.reload_tick.is_some_and(|due| tick >= due) {
                if let Some(player) = players.get_mut(id) {
                    player.snapshot.ammo = 30;
                }
                actor.reload_tick = None;
            }
        }
    }

    pub(crate) fn after_step(&mut self, players: &mut BTreeMap<Uuid, Player>, tick: u64) {
        while self
            .shots
            .front()
            .is_some_and(|shot| tick.saturating_sub(shot.tick) >= u64::from(self.tick_hz))
        {
            self.shots.pop_front();
        }
        if self.phase != Phase::Running {
            return;
        }
        self.resolve_shots(players, tick);
        if self.settings.mode == Mode::CaptureTheFlag {
            self.update_flags(players, tick);
        }
        let elapsed = tick - self.start_tick.unwrap();
        if self.settings.mode == Mode::BattleRoyale
            && elapsed > 0
            && elapsed.is_multiple_of(u64::from(self.tick_hz))
        {
            let radius = self.zone_radius(tick);
            let victims: Vec<_> = players
                .iter()
                .filter(|(_, p)| {
                    p.snapshot.health > 0
                        && p.snapshot.position.x.hypot(p.snapshot.position.z) > radius
                })
                .map(|(id, _)| *id)
                .collect();
            for id in victims {
                let player = players.get_mut(&id).unwrap();
                player.snapshot.health = player.snapshot.health.saturating_sub(10);
                if player.snapshot.health == 0 {
                    self.record_death(players, id, None, tick);
                }
            }
        }
        self.evaluate_result(players, tick);
    }

    fn resolve_shots(&mut self, players: &mut BTreeMap<Uuid, Player>, tick: u64) {
        // All rays use the same post-movement state before damage is applied.
        let pending = std::mem::take(&mut self.pending_shots);
        let mut events = Vec::with_capacity(pending.len());
        let mut damages = Vec::with_capacity(pending.len());
        for (id, fire) in pending {
            let Some(shooter) = players.get(&id).filter(|p| p.snapshot.health > 0) else {
                continue;
            };
            let mut origin = shooter.snapshot.position;
            origin.y += 1.5;
            let target = players
                .iter()
                .filter(|(target_id, p)| **target_id != id && p.snapshot.health > 0)
                .filter_map(|(target_id, p)| {
                    let body =
                        combat::body_intersection(origin, fire.direction, p.snapshot.position);
                    let head =
                        combat::head_intersection(origin, fire.direction, p.snapshot.position);
                    let distance = match (body, head) {
                        (Some(b), Some(h)) => b.min(h),
                        (Some(d), None) | (None, Some(d)) => d,
                        (None, None) => return None,
                    };
                    Some((*target_id, distance, head.is_some()))
                })
                .min_by(|a, b| a.1.total_cmp(&b.1))
                .filter(|(_, distance, _)| {
                    self.map.is_none_or(|map| {
                        let d = fire.direction;
                        !map.ray_blocked([origin.x, origin.y, origin.z], [d.x, d.y, d.z], *distance)
                    })
                })
                .map(|(target_id, _, headshot)| (target_id, headshot));
            // Weapon/rarity hints are not an inventory proof. Never let a client
            // award itself legendary/sniper damage; use server-owned combat rules.
            let damage = combat::SHOT_DAMAGE;
            players.get_mut(&id).unwrap().snapshot.ammo -= 1;
            self.roster.get_mut(&id).unwrap().processed_shot_sequence = fire.shot_sequence;
            events.push(ShotEvent {
                shooter_id: id,
                shot_sequence: fire.shot_sequence,
                tick,
                origin,
                direction: fire.direction,
                hit_player_id: target.map(|(target_id, _)| target_id),
                applied_damage: 0,
            });
            damages.push(damage);
        }
        for (mut event, damage) in events.into_iter().zip(damages) {
            if let Some(target) = event.hit_player_id
                && self.roster[&target].team_id != self.roster[&event.shooter_id].team_id
            {
                let state = &mut players.get_mut(&target).unwrap().snapshot;
                if state.health > 0 {
                    let shield_damage = state.shield.min(damage);
                    state.shield -= shield_damage;
                    let health_damage = state.health.min(damage - shield_damage);
                    state.health -= health_damage;
                    event.applied_damage = shield_damage + health_damage;
                    if state.health == 0 {
                        self.record_death(players, target, Some(event.shooter_id), tick);
                    }
                }
            }
            if self.shots.len() == 64 {
                self.shots.pop_front();
            }
            self.shots.push_back(event);
        }
    }

    fn record_death(
        &mut self,
        players: &mut BTreeMap<Uuid, Player>,
        id: Uuid,
        killer: Option<Uuid>,
        tick: u64,
    ) {
        let position = players[&id].snapshot.position;
        players.get_mut(&id).unwrap().snapshot.velocity = Vector3::default();
        let actor = self.roster.get_mut(&id).unwrap();
        actor.deaths += 1;
        actor.reload_tick = None;
        actor.respawn_tick = if self.settings.mode == Mode::BattleRoyale {
            None
        } else {
            Some(tick + 3 * u64::from(self.tick_hz))
        };
        self.drop_flags(id, position, tick);
        if let Some(killer) = killer {
            let killer = self.roster.get_mut(&killer).unwrap();
            killer.kills += 1;
            if matches!(self.settings.mode, Mode::RedVsBlue | Mode::Deathmatch) {
                self.scores[usize::from(killer.team_id - 1)] += 1;
            }
        }
    }

    fn drop_flags(&mut self, id: Uuid, position: Vector3, tick: u64) {
        for flag in &mut self.flags {
            if flag.carrier == Some(id) {
                flag.carrier = None;
                flag.position = position;
                flag.return_tick = Some(tick + 15 * u64::from(self.tick_hz));
            }
        }
    }

    fn update_flags(&mut self, players: &BTreeMap<Uuid, Player>, tick: u64) {
        for flag in &mut self.flags {
            if flag.return_tick.is_some_and(|due| tick >= due) {
                flag.reset();
            }
            if let Some(id) = flag.carrier {
                flag.position = players[&id].snapshot.position;
            }
            if flag.return_tick.is_some()
                && players.iter().any(|(id, p)| {
                    p.snapshot.health > 0
                        && self.roster[id].team_id == flag.team_id
                        && close(p.snapshot.position, flag.position)
                })
            {
                flag.reset();
            }
        }
        for (id, player) in players.iter().filter(|(_, p)| p.snapshot.health > 0) {
            let team = self.roster[id].team_id;
            if self.flags.iter().any(|f| f.carrier == Some(*id)) {
                continue;
            }
            for flag in &mut self.flags {
                if flag.team_id != team
                    && flag.carrier.is_none()
                    && close(player.snapshot.position, flag.position)
                {
                    flag.carrier = Some(*id);
                    flag.position = player.snapshot.position;
                    flag.return_tick = None;
                }
            }
        }
        let captures: Vec<_> = self
            .flags
            .iter()
            .enumerate()
            .filter_map(|(index, flag)| {
                let id = flag.carrier?;
                let team = self.roster[&id].team_id;
                let home = &self.flags[usize::from(team - 1)];
                (home.carrier.is_none()
                    && home.return_tick.is_none()
                    && close(players[&id].snapshot.position, home.base))
                .then_some((index, team))
            })
            .collect();
        for (index, team) in captures {
            self.scores[usize::from(team - 1)] += 1;
            self.flags[index].reset();
        }
    }

    fn evaluate_result(&mut self, players: &mut BTreeMap<Uuid, Player>, tick: u64) {
        if self.practice {
            return;
        }
        let alive_teams: Vec<_> = (1..=self.settings.team_count)
            .filter(|team| {
                self.roster.iter().any(|(id, p)| {
                    p.team_id == *team
                        && p.connected
                        && (self.settings.mode != Mode::BattleRoyale
                            || players.get(id).is_some_and(|p| p.snapshot.health > 0))
                })
            })
            .collect();
        let result = if alive_teams.len() <= 1 {
            Some(MatchResult {
                winner_team_id: alive_teams.first().copied(),
                reason: if self.settings.mode == Mode::BattleRoyale {
                    if alive_teams.is_empty() {
                        "mutual_elimination"
                    } else {
                        "last_team_standing"
                    }
                } else {
                    "forfeit"
                },
            })
        } else if self
            .settings
            .score_limit()
            .is_some_and(|limit| self.scores.iter().any(|score| *score >= limit))
        {
            Some(MatchResult {
                winner_team_id: self.score_winner(),
                reason: "score_limit",
            })
        } else if tick - self.start_tick.unwrap() >= 300 * u64::from(self.tick_hz) {
            Some(MatchResult {
                winner_team_id: if self.settings.mode == Mode::BattleRoyale {
                    None
                } else {
                    self.score_winner()
                },
                reason: "time_limit",
            })
        } else {
            None
        };
        if let Some(result) = result {
            self.phase = Phase::Finished;
            self.finish_tick = Some(tick);
            self.result = Some(result);
            self.pending_shots.clear();
            for actor in self.roster.values_mut() {
                actor.reload_tick = None;
                actor.respawn_tick = None;
            }
            for player in players.values_mut() {
                player.snapshot.velocity = Vector3::default();
            }
        }
    }

    fn score_winner(&self) -> Option<u8> {
        let max = self.scores.iter().max()?;
        let teams: Vec<_> = self
            .scores
            .iter()
            .enumerate()
            .filter(|(_, score)| *score == max)
            .map(|(index, _)| index as u8 + 1)
            .collect();
        if teams.len() == 1 {
            Some(teams[0])
        } else {
            None
        }
    }

    fn zone_radius(&self, tick: u64) -> f32 {
        let tick = self.finish_tick.map_or(tick, |finished| tick.min(finished));
        let elapsed = self
            .start_tick
            .map_or(0, |start| tick.saturating_sub(start));
        self.map.map_or(45.0, MapGeom::zone_start)
            * (1.0 - elapsed as f32 / (180.0 * self.tick_hz as f32)).clamp(0.0, 1.0)
    }

    pub(crate) fn snapshot(&self, players: &BTreeMap<Uuid, Player>, tick: u64) -> GameSnapshot {
        let ms = |tick: u64| tick * 1000 / u64::from(self.tick_hz);
        GameSnapshot {
            practice: self.practice,
            invulnerable: self.invulnerable,
            settings: self.settings,
            map_id: self.map_id(),
            host_player_id: self.host_player_id,
            phase: self.phase,
            countdown_ends_at_ms: self.countdown_tick.map(ms),
            started_at_ms: self.start_tick.map(ms),
            ends_at_ms: if self.practice {
                None
            } else {
                self.start_tick
                    .map(|start| ms(start + 300 * u64::from(self.tick_hz)))
            },
            score_limit: if self.practice {
                None
            } else {
                self.settings.score_limit()
            },
            teams: (1..=self.settings.team_count)
                .map(|team| TeamSnapshot {
                    team_id: team,
                    color: if matches!(self.settings.mode, Mode::CaptureTheFlag | Mode::RedVsBlue) {
                        Some(if team == 1 { "red" } else { "blue" })
                    } else {
                        None
                    },
                    score: self.scores[usize::from(team - 1)],
                    player_ids: self
                        .roster
                        .iter()
                        .filter(|(_, p)| p.team_id == team)
                        .map(|(id, _)| *id)
                        .collect(),
                    alive_count: self
                        .roster
                        .iter()
                        .filter(|(id, p)| {
                            p.team_id == team
                                && players.get(id).is_some_and(|p| p.snapshot.health > 0)
                        })
                        .count(),
                })
                .collect(),
            roster: self
                .roster
                .iter()
                .map(|(id, actor)| RosterSnapshot {
                    player_id: *id,
                    skin_id: actor.skin_id.clone(),
                    team_id: actor.team_id,
                    kills: actor.kills,
                    deaths: actor.deaths,
                    connected: actor.connected,
                    alive: players.get(id).is_some_and(|p| p.snapshot.health > 0),
                    respawn_at_ms: actor.respawn_tick.map(ms),
                    reload_ends_at_ms: actor.reload_tick.map(ms),
                    last_processed_shot_sequence: actor.processed_shot_sequence,
                })
                .collect(),
            flags: self
                .flags
                .iter()
                .map(|f| FlagSnapshot {
                    team_id: f.team_id,
                    status: if f.carrier.is_some() {
                        FlagStatus::Carried
                    } else if f.return_tick.is_some() {
                        FlagStatus::Dropped
                    } else {
                        FlagStatus::AtBase
                    },
                    position: f.position,
                    carrier_id: f.carrier,
                    return_at_ms: f.return_tick.map(ms),
                })
                .collect(),
            zone: (self.settings.mode == Mode::BattleRoyale).then(|| ZoneSnapshot {
                center: Vector3::default(),
                radius: self.zone_radius(tick),
                damage_per_second: 10,
            }),
            result: self.result,
            recent_shots: self.shots.iter().cloned().collect(),
        }
    }
}

fn base_position(team: u8) -> Vector3 {
    Vector3 {
        x: if team == 1 { -35.0 } else { 35.0 },
        y: 0.0,
        z: 0.0,
    }
}
fn close(a: Vector3, b: Vector3) -> bool {
    (a.x - b.x).hypot(a.y - b.y).hypot(a.z - b.z) <= 1.5
}
