use std::collections::BTreeMap;

use tokio::time::{Duration, Instant};
use uuid::Uuid;

use crate::domain::{Input, PlayerSnapshot, Snapshot, Vector3, WireError};
use crate::game::{Fire, Game, Phase, Settings, SnapshotV2};
use crate::maps::MapGeom;

pub const MOVE_SPEED: f32 = 6.0;
pub const GRAVITY: f32 = 20.0;
pub const JUMP_SPEED: f32 = 8.0;
pub const ARENA_LIMIT: f32 = 50.0;
pub const INPUT_TIMEOUT: Duration = Duration::from_millis(250);

#[cfg(test)]
mod practice_tests {
    use super::*;
    use crate::game::{Mode, PracticeAction};
    #[test]
    fn solo_tests_stay_running_on_every_map_and_tools_cannot_affect_normal_games() {
        for map in ["epsi-nantes", "nantes-chateau", "depot", "range"] {
            for mode in [Mode::Deathmatch, Mode::RedVsBlue, Mode::CaptureTheFlag] {
                let mut world = World::new_game(
                    Uuid::new_v4(),
                    10,
                    Settings {
                        mode,
                        squad_size: 1,
                        team_count: 2,
                    },
                )
                .with_map(crate::maps::by_id(map).unwrap());
                let id = Uuid::new_v4();
                world.join(id, "Admin test".into(), Some(1)).unwrap();
                assert_eq!(
                    world.start_match(id).unwrap_err().code,
                    "not_enough_players"
                );
                assert_eq!(
                    world
                        .practice_action(id, PracticeAction::Refill)
                        .unwrap_err()
                        .code,
                    "admin_required"
                );
                world.set_practice();
                world.start_match(id).unwrap();
                for _ in 0..12 {
                    world.step(Instant::now());
                }
                world
                    .practice_action(id, PracticeAction::Damage { amount: 75 })
                    .unwrap();
                assert_eq!(world.snapshot().players[0].health, 75);
                world.practice_action(id, PracticeAction::Respawn).unwrap();
                assert_eq!(world.snapshot().players[0].health, 100);
                for _ in 0..3100 {
                    world.step(Instant::now());
                }
                let snapshot = world.snapshot_v2();
                assert_eq!(snapshot.game.phase, Phase::Running);
                assert!(snapshot.game.result.is_none());
                assert!(snapshot.game.ends_at_ms.is_none());
                assert!(snapshot.game.score_limit.is_none());
                assert_eq!(
                    world
                        .practice_action(id, PracticeAction::Teleport { spawn_index: 255 })
                        .unwrap_err()
                        .code,
                    "invalid_request"
                );
            }
        }
    }
}

pub(crate) struct Player {
    pub(crate) snapshot: PlayerSnapshot,
    input: Input,
    last_input: Instant,
    jump_pending: bool,
}

impl Player {
    pub(crate) fn respawn(&mut self, position: Vector3) {
        self.snapshot.position = position;
        self.snapshot.velocity = Vector3::default();
        self.snapshot.grounded = true;
        self.snapshot.health = 100;
        self.snapshot.shield = 50;
        self.snapshot.ammo = 30;
        self.input.move_x = 0.0;
        self.input.move_z = 0.0;
        self.input.jump = false;
        self.jump_pending = false;
    }
}

pub struct World {
    match_id: Uuid,
    tick_hz: u32,
    tick: u64,
    players: BTreeMap<Uuid, Player>,
    game: Option<Game>,
    map: Option<&'static MapGeom>,
    pub empty_since: Instant,
}

impl World {
    pub fn new(match_id: Uuid, tick_hz: u32) -> Self {
        Self {
            match_id,
            tick_hz,
            tick: 0,
            players: BTreeMap::new(),
            game: None,
            map: None,
            empty_since: Instant::now(),
        }
    }

    pub fn player_count(&self) -> usize {
        self.players.len()
    }

    pub fn new_game(match_id: Uuid, tick_hz: u32, settings: Settings) -> Self {
        Self {
            game: Some(Game::new(settings, tick_hz)),
            ..Self::new(match_id, tick_hz)
        }
    }

    /// Joue sur une vraie carte : collisions, points d'apparition, zone et tirs bloqués par les murs.
    pub fn with_map(mut self, map: &'static MapGeom) -> Self {
        self.map = Some(map);
        if let Some(game) = &mut self.game {
            game.set_map(map);
        }
        self
    }

    pub fn set_skin(&mut self, id: Uuid, skin: &str) {
        if let Some(game) = &mut self.game {
            game.set_skin(id, skin);
        }
    }

    pub fn game(&self) -> Option<&Game> {
        self.game.as_ref()
    }

    pub(crate) fn set_practice(&mut self) {
        if let Some(game) = &mut self.game {
            game.practice = true;
        }
    }
    pub(crate) fn practice_action(
        &mut self,
        id: Uuid,
        action: crate::game::PracticeAction,
    ) -> Result<(), WireError> {
        self.game
            .as_mut()
            .ok_or(WireError::new("invalid_request", "No test room"))?
            .practice_action(&mut self.players, id, action, self.tick)
    }

    pub fn fire(&mut self, id: Uuid, fire: Fire) -> Result<(), WireError> {
        self.game
            .as_mut()
            .ok_or(WireError::new(
                "invalid_message",
                "Combat requires protocol v2",
            ))?
            .queue_fire(&self.players, id, fire, self.tick)
    }

    pub fn start_match(&mut self, id: Uuid) -> Result<(), WireError> {
        self.game
            .as_mut()
            .ok_or(WireError::new("invalid_message", "This match has no lobby"))?
            .start_match(id, self.tick)
    }

    pub fn reload(&mut self, id: Uuid) -> Result<(), WireError> {
        self.game
            .as_mut()
            .ok_or(WireError::new(
                "invalid_message",
                "Combat requires protocol v2",
            ))?
            .reload(&self.players, id, self.tick)
    }

    pub fn snapshot_v2(&self) -> SnapshotV2 {
        SnapshotV2 {
            state: self.snapshot(),
            game: self
                .game
                .as_ref()
                .expect("v2 world")
                .snapshot(&self.players, self.tick),
        }
    }

    pub fn join(&mut self, id: Uuid, name: String, capacity: Option<u8>) -> Result<(), WireError> {
        self.join_on_team(id, name, capacity, None)
    }

    pub fn join_on_team(
        &mut self,
        id: Uuid,
        name: String,
        capacity: Option<u8>,
        team: Option<u8>,
    ) -> Result<(), WireError> {
        if self
            .game
            .as_ref()
            .is_some_and(|game| matches!(game.phase, Phase::Running | Phase::Finished))
        {
            return Err(WireError::new("match_locked", "Match has already started"));
        }
        if self.players.contains_key(&id) {
            return Err(WireError::new(
                "already_joined",
                "Player is already present",
            ));
        }
        if capacity.is_some_and(|capacity| self.players.len() >= usize::from(capacity)) {
            return Err(WireError::new("match_full", "Match is full"));
        }
        // Spawn positions are deterministic; no player/player collisions in v1.
        let slot = self.players.len() as f32;
        let position = if let Some(game) = &mut self.game {
            game.assign(id, team)?
        } else {
            Vector3 {
                x: slot * 2.0,
                y: 0.0,
                z: 0.0,
            }
        };
        self.players.insert(
            id,
            Player {
                snapshot: PlayerSnapshot {
                    player_id: id,
                    display_name: name,
                    position,
                    velocity: Vector3::default(),
                    grounded: true,
                    health: 100,
                    shield: 50,
                    ammo: 30,
                    last_processed_sequence: 0,
                },
                input: Input {
                    sequence: 0,
                    move_x: 0.0,
                    move_z: 0.0,
                    jump: false,
                },
                last_input: Instant::now(),
                jump_pending: false,
            },
        );
        Ok(())
    }

    pub fn leave(&mut self, id: Uuid) {
        if let Some(player) = self.players.get(&id)
            && let Some(game) = &mut self.game
        {
            game.leave(id, player.snapshot.position, self.tick);
        }
        if self.players.remove(&id).is_some() && self.players.is_empty() {
            self.empty_since = Instant::now();
        }
    }

    pub fn input(&mut self, id: Uuid, input: Input, now: Instant) -> Result<(), WireError> {
        input.validate()?;
        if self
            .game
            .as_ref()
            .is_some_and(|game| game.phase == Phase::Finished)
        {
            return Err(WireError::new("not_running", "Match is finished"));
        }
        let player = self
            .players
            .get_mut(&id)
            .ok_or(WireError::new("not_joined", "Join a match first"))?;
        if player.snapshot.health == 0 {
            return Err(WireError::new("player_eliminated", "Player is eliminated"));
        }
        if input.sequence <= player.input.sequence {
            return Err(WireError::new("invalid_sequence", "Sequence must increase"));
        }
        player.jump_pending |= input.jump;
        player.input = input;
        player.last_input = now;
        Ok(())
    }

    pub fn step(&mut self, now: Instant) {
        let dt = 1.0 / self.tick_hz as f32;
        self.tick += 1;
        let mut game = self.game.take();
        let map = self.map;
        if let Some(game) = &mut game {
            game.before_step(&mut self.players, self.tick);
        }
        for player in self.players.values_mut() {
            if player.snapshot.health == 0
                || game
                    .as_ref()
                    .is_some_and(|game| game.phase == Phase::Finished)
            {
                continue;
            }
            let state = &mut player.snapshot;
            let fresh = now.saturating_duration_since(player.last_input) < INPUT_TIMEOUT;
            let (mut x, mut z) = if fresh {
                (player.input.move_x, player.input.move_z)
            } else {
                (0.0, 0.0)
            };
            let length = x.hypot(z);
            if length > 1.0 {
                x /= length;
                z /= length;
            }
            if let Some(map) = map {
                let jump = player.jump_pending && fresh;
                player.jump_pending = false;
                map.step(state, x, z, jump, dt);
                state.last_processed_sequence = player.input.sequence;
                continue;
            }
            state.velocity.x = x * MOVE_SPEED;
            state.velocity.z = z * MOVE_SPEED;
            if player.jump_pending && fresh && state.grounded {
                state.velocity.y = JUMP_SPEED;
                state.grounded = false;
            }
            player.jump_pending = false;
            if !state.grounded {
                state.velocity.y -= GRAVITY * dt;
            }
            state.position.x =
                (state.position.x + state.velocity.x * dt).clamp(-ARENA_LIMIT, ARENA_LIMIT);
            state.position.z =
                (state.position.z + state.velocity.z * dt).clamp(-ARENA_LIMIT, ARENA_LIMIT);
            state.position.y += state.velocity.y * dt;
            if state.position.y <= 0.0 {
                state.position.y = 0.0;
                state.velocity.y = 0.0;
                state.grounded = true;
            }
            if (state.position.x >= ARENA_LIMIT && state.velocity.x > 0.0)
                || (state.position.x <= -ARENA_LIMIT && state.velocity.x < 0.0)
            {
                state.velocity.x = 0.0;
            }
            if (state.position.z >= ARENA_LIMIT && state.velocity.z > 0.0)
                || (state.position.z <= -ARENA_LIMIT && state.velocity.z < 0.0)
            {
                state.velocity.z = 0.0;
            }
            state.last_processed_sequence = player.input.sequence;
        }
        if let Some(game) = &mut game {
            game.after_step(&mut self.players, self.tick);
        }
        self.game = game;
    }

    pub fn snapshot(&self) -> Snapshot {
        Snapshot {
            match_id: self.match_id,
            tick: self.tick,
            server_time_ms: self.tick * 1000 / u64::from(self.tick_hz),
            players: self.players.values().map(|p| p.snapshot.clone()).collect(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn setup() -> (World, Uuid) {
        let mut world = World::new(Uuid::new_v4(), 60);
        let id = Uuid::new_v4();
        world.join(id, "Pilot".into(), Some(8)).unwrap();
        (world, id)
    }
    fn command(sequence: u64, x: f32, z: f32, jump: bool) -> Input {
        Input {
            sequence,
            move_x: x,
            move_z: z,
            jump,
        }
    }

    #[test]
    fn rejects_invalid_values_and_replayed_commands() {
        let (mut world, id) = setup();
        for input in [
            command(0, 0.0, 0.0, false),
            command(1, f32::NAN, 0.0, false),
            command(1, f32::INFINITY, 0.0, false),
            command(1, 1.01, 0.0, false),
            command(crate::domain::MAX_SAFE_INTEGER + 1, 0.0, 0.0, false),
        ] {
            assert!(world.input(id, input, Instant::now()).is_err());
        }
        world
            .input(id, command(2, 1.0, 0.0, false), Instant::now())
            .unwrap();
        assert!(
            world
                .input(id, command(2, 0.0, 0.0, false), Instant::now())
                .is_err()
        );
        assert!(
            world
                .input(id, command(1, 0.0, 0.0, false), Instant::now())
                .is_err()
        );
        assert_eq!(world.snapshot().players[0].last_processed_sequence, 0);
        world.step(Instant::now());
        assert_eq!(world.snapshot().players[0].last_processed_sequence, 2);
    }

    #[test]
    fn diagonal_and_command_flood_do_not_increase_speed() {
        let (mut world, id) = setup();
        let now = Instant::now();
        for sequence in 1..=100 {
            world
                .input(id, command(sequence, 1.0, 1.0, false), now)
                .unwrap();
        }
        world.step(now);
        let p = &world.snapshot().players[0];
        assert!((p.position.x.hypot(p.position.z) - MOVE_SPEED / 60.0).abs() < 0.0001);
        assert_eq!(p.last_processed_sequence, 100);
    }

    #[test]
    fn stale_input_stops_and_jump_cannot_repeat_in_air() {
        let (mut world, id) = setup();
        let now = Instant::now();
        world.input(id, command(1, 1.0, 0.0, true), now).unwrap();
        world.step(now);
        let first_vy = world.snapshot().players[0].velocity.y;
        world.input(id, command(2, 1.0, 0.0, true), now).unwrap();
        world.step(now);
        assert!(world.snapshot().players[0].velocity.y < first_vy);
        let x = world.snapshot().players[0].position.x;
        for _ in 0..120 {
            world.step(now + INPUT_TIMEOUT);
        }
        let p = &world.snapshot().players[0];
        assert_eq!(p.position.x, x);
        assert_eq!(p.position.y, 0.0);
        assert!(p.grounded);
    }

    #[test]
    fn arena_bounds_and_resource_values_are_authoritative() {
        let (mut world, id) = setup();
        let now = Instant::now();
        for seq in 1..=1000 {
            world
                .input(id, command(seq, 1.0, -1.0, false), now)
                .unwrap();
            world.step(now);
        }
        let p = &world.snapshot().players[0];
        assert_eq!((p.position.x, p.position.z), (ARENA_LIMIT, -ARENA_LIMIT));
        assert_eq!((p.velocity.x, p.velocity.z), (0.0, 0.0));
        assert_eq!((p.health, p.shield, p.ammo), (100, 50, 30));
    }
}

#[cfg(test)]
mod mode_tests {
    use super::*;

    #[test]
    fn flag_capture_and_return_use_the_selected_training_map_bases() {
        for map in crate::maps::all()
            .iter()
            .filter(|map| map.id != "battle-royale")
        {
            let settings = Settings {
                mode: crate::game::Mode::CaptureTheFlag,
                squad_size: 4,
                team_count: 2,
            };
            let mut world = World::new_game(Uuid::new_v4(), 60, settings).with_map(map);
            let (a, b) = (Uuid::new_v4(), Uuid::new_v4());
            world.join_on_team(a, "A".into(), None, Some(1)).unwrap();
            world.join_on_team(b, "B".into(), None, Some(2)).unwrap();
            world.start_match(a).unwrap();
            advance(&mut world, COUNTDOWN_TICKS);
            let snapshot = world.snapshot_v2();
            assert_eq!(snapshot.game.map_id, Some(map.id.as_str()));
            let (home, away) = (
                snapshot.game.flags[0].position,
                snapshot.game.flags[1].position,
            );
            assert!((home.x - away.x).hypot(home.z - away.z) > 5.0);
            world.players.get_mut(&a).unwrap().snapshot.position = away;
            advance(&mut world, 1);
            assert_eq!(world.snapshot_v2().game.flags[1].carrier_id, Some(a));
            world.players.get_mut(&a).unwrap().snapshot.position = home;
            advance(&mut world, 1);
            let snapshot = world.snapshot_v2();
            assert_eq!(snapshot.game.teams[0].score, 1);
            assert!(matches!(
                snapshot.game.flags[1].status,
                crate::game::FlagStatus::AtBase
            ));
            assert_eq!(snapshot.game.flags[1].position.x, away.x);
            let mut positions = std::collections::BTreeSet::new();
            for team in 1..=2 {
                for slot in 0..4 {
                    let point = map.team_spawn(team, slot, 4);
                    assert!(
                        positions.insert(point.map(f32::to_bits)),
                        "Squads must have distinct spawn slots on {}",
                        map.id
                    );
                }
            }
        }
    }

    #[test]
    fn fixed_camps_enforce_the_four_player_squad_limit() {
        for mode in [
            crate::game::Mode::RedVsBlue,
            crate::game::Mode::CaptureTheFlag,
        ] {
            let (mut world, _) = populated(mode, 4);
            assert_eq!(world.player_count(), 8);
            assert_eq!(
                world
                    .join(Uuid::new_v4(), "Extra".into(), None)
                    .unwrap_err()
                    .code,
                "match_full"
            );
            assert_eq!(
                world
                    .join_on_team(Uuid::new_v4(), "Extra".into(), None, Some(1))
                    .unwrap_err()
                    .code,
                "team_full"
            );
        }
    }

    #[test]
    fn only_the_host_can_launch_and_the_role_transfers_on_departure() {
        let settings = Settings {
            mode: crate::game::Mode::Deathmatch,
            squad_size: 4,
            team_count: 2,
        };
        let mut world = World::new_game(Uuid::new_v4(), 60, settings);
        let (host, next, newcomer) = (Uuid::new_v4(), Uuid::new_v4(), Uuid::new_v4());
        world
            .join_on_team(host, "Host".into(), None, Some(1))
            .unwrap();
        assert_eq!(
            world.start_match(host).unwrap_err().code,
            "not_enough_players"
        );
        world
            .join_on_team(next, "Next".into(), None, Some(2))
            .unwrap();
        advance(&mut world, 1200);
        assert_eq!(world.game().unwrap().phase, crate::game::Phase::Waiting);
        assert_eq!(world.start_match(next).unwrap_err().code, "not_host");
        world.leave(host);
        assert_eq!(world.snapshot_v2().game.host_player_id, Some(next));
        world
            .join_on_team(newcomer, "Third".into(), None, Some(1))
            .unwrap();
        assert_eq!(world.start_match(host).unwrap_err().code, "not_host");
        world.start_match(next).unwrap();
        assert_eq!(world.game().unwrap().phase, crate::game::Phase::Countdown);
        assert_eq!(world.start_match(next).unwrap_err().code, "match_locked");
        advance(&mut world, COUNTDOWN_TICKS);
        assert_eq!(world.game().unwrap().phase, crate::game::Phase::Running);
    }
    use crate::game::{FlagStatus, Mode};

    /// Compte à rebours de 15 s à 60 Hz.
    const COUNTDOWN_TICKS: u64 = 900;

    fn advance(world: &mut World, ticks: u64) {
        for _ in 0..ticks {
            world.step(Instant::now());
        }
    }

    fn populated(mode: Mode, squad_size: u8) -> (World, Vec<Uuid>) {
        let settings = Settings {
            mode,
            squad_size,
            team_count: 2,
        };
        let mut world = World::new_game(Uuid::new_v4(), 60, settings);
        let mut ids = Vec::new();
        for team in 1..=2 {
            for slot in 0..squad_size {
                let id = Uuid::new_v4();
                world
                    .join_on_team(id, format!("P{team}-{slot}"), None, Some(team))
                    .unwrap();
                ids.push(id);
            }
        }
        world.start_match(ids[0]).unwrap();
        (world, ids)
    }

    fn running(mode: Mode) -> (World, Uuid, Uuid) {
        let (mut world, ids) = populated(mode, 1);
        advance(&mut world, COUNTDOWN_TICKS + 1);
        assert_eq!(world.game().unwrap().phase, Phase::Running);
        (world, ids[0], ids[1])
    }

    fn align(world: &mut World, shooter: Uuid, target: Uuid) {
        world.players.get_mut(&shooter).unwrap().snapshot.position = Vector3::default();
        world.players.get_mut(&target).unwrap().snapshot.position = Vector3 {
            x: 10.0,
            y: 0.0,
            z: 0.0,
        };
    }

    fn fire(sequence: u64, x: f32) -> Fire {
        Fire {
            shot_sequence: sequence,
            direction: Vector3 { x, y: 0.0, z: 0.0 },
            weapon: None,
            rarity: None,
        }
    }

    #[test]
    fn all_four_modes_start_in_solo_duo_and_trio_with_exact_rosters() {
        for mode in [
            Mode::CaptureTheFlag,
            Mode::RedVsBlue,
            Mode::Deathmatch,
            Mode::BattleRoyale,
        ] {
            for size in 1..=4 {
                let (mut world, _) = populated(mode, size);
                advance(&mut world, 1);
                assert_eq!(world.game().unwrap().phase, Phase::Countdown);
                advance(&mut world, COUNTDOWN_TICKS);
                let snapshot = world.snapshot_v2();
                assert_eq!(snapshot.game.phase, Phase::Running);
                assert_eq!(snapshot.state.players.len(), usize::from(size * 2));
                for team in snapshot.game.teams {
                    assert_eq!(team.player_ids.len(), usize::from(size));
                }
                assert_eq!(
                    world
                        .join(Uuid::new_v4(), "Late".into(), None)
                        .unwrap_err()
                        .code,
                    "match_locked"
                );
            }
        }
    }

    #[test]
    fn assignment_has_no_maximum_and_countdown_needs_two_teams() {
        let settings = Settings {
            mode: Mode::BattleRoyale,
            squad_size: 3,
            team_count: 2,
        };
        settings.validate().unwrap();
        let mut world = World::new_game(Uuid::new_v4(), 60, settings);
        world.join(Uuid::new_v4(), "P".into(), None).unwrap();
        advance(&mut world, 1);
        assert_eq!(world.game().unwrap().phase, Phase::Waiting);
        for _ in 0..59 {
            world.join(Uuid::new_v4(), "P".into(), None).unwrap();
        }
        let teams = world.snapshot_v2().game.teams;
        assert_eq!(teams.len(), 20);
        assert!(teams.iter().all(|team| team.player_ids.len() == 3));

        let (mut world, ids) = populated(Mode::Deathmatch, 2);
        advance(&mut world, 1);
        assert_eq!(world.game().unwrap().phase, Phase::Countdown);
        world.leave(ids[0]);
        advance(&mut world, 1);
        assert_eq!(world.game().unwrap().phase, Phase::Countdown);
        world.leave(ids[1]);
        advance(&mut world, 300);
        assert_eq!(world.game().unwrap().phase, Phase::Waiting);
        assert_eq!(
            world
                .join_on_team(Uuid::new_v4(), "P".into(), None, Some(3))
                .unwrap_err()
                .code,
            "invalid_team"
        );
        assert_eq!(
            world
                .join_on_team(Uuid::new_v4(), "P".into(), None, Some(2))
                .unwrap_err()
                .code,
            "team_full"
        );
    }

    #[test]
    fn combat_absorbs_shield_and_respects_ammo_cooldown_replays_and_respawn() {
        let (mut world, a, b) = running(Mode::Deathmatch);
        align(&mut world, a, b);
        world.fire(a, fire(1, 1.0)).unwrap();
        assert_eq!(world.fire(a, fire(2, 1.0)).unwrap_err().code, "cooldown");
        advance(&mut world, 1);
        assert_eq!(world.players[&b].snapshot.shield, 15);
        assert_eq!(world.players[&b].snapshot.health, 100);
        assert_eq!(world.players[&a].snapshot.ammo, 29);
        assert_eq!(
            world.fire(a, fire(1, 1.0)).unwrap_err().code,
            "invalid_sequence"
        );
        for sequence in 2..=5 {
            advance(&mut world, 12);
            world.fire(a, fire(sequence, 1.0)).unwrap();
            advance(&mut world, 1);
        }
        assert_eq!(world.players[&b].snapshot.health, 0);
        assert_eq!(world.snapshot_v2().game.teams[0].score, 1);
        assert_eq!(
            world
                .snapshot_v2()
                .game
                .roster
                .iter()
                .find(|p| p.player_id == a)
                .unwrap()
                .kills,
            1
        );
        assert!(
            world
                .input(
                    b,
                    Input {
                        sequence: 1,
                        move_x: 1.0,
                        move_z: 0.0,
                        jump: false
                    },
                    Instant::now()
                )
                .is_err()
        );
        advance(&mut world, 179);
        assert_eq!(world.players[&b].snapshot.health, 0);
        advance(&mut world, 1);
        assert_eq!(world.players[&b].snapshot.health, 100);
        assert_eq!(world.players[&b].snapshot.shield, 50);
        assert_eq!(world.players[&b].snapshot.ammo, 30);
    }

    #[test]
    fn forged_weapon_and_rarity_do_not_increase_authoritative_damage() {
        for weapon in [
            crate::combat::WeaponKind::Pistol,
            crate::combat::WeaponKind::Sniper,
        ] {
            let (mut world, a, b) = running(Mode::Deathmatch);
            align(&mut world, a, b);
            let mut shot = fire(1, 1.0);
            shot.weapon = Some(weapon);
            shot.rarity = Some(crate::combat::Rarity::Legendary);
            world.fire(a, shot).unwrap();
            advance(&mut world, 1);
            let event = &world.snapshot_v2().game.recent_shots[0];
            assert_eq!(event.hit_player_id, Some(b));
            assert_eq!(event.applied_damage, crate::combat::SHOT_DAMAGE);
            assert_eq!(world.players[&b].snapshot.shield, 15);
            assert_eq!(world.players[&b].snapshot.health, 100);
        }
    }

    #[test]
    fn reload_takes_two_seconds_and_shots_require_ammunition() {
        let (mut world, a, b) = running(Mode::RedVsBlue);
        align(&mut world, a, b);
        world.players.get_mut(&a).unwrap().snapshot.ammo = 0;
        assert_eq!(world.fire(a, fire(1, 1.0)).unwrap_err().code, "no_ammo");
        world.reload(a).unwrap();
        assert_eq!(world.fire(a, fire(1, 1.0)).unwrap_err().code, "reloading");
        advance(&mut world, 119);
        assert_eq!(world.players[&a].snapshot.ammo, 0);
        advance(&mut world, 1);
        assert_eq!(world.players[&a].snapshot.ammo, 30);
        world.fire(a, fire(1, 1.0)).unwrap();
    }

    #[test]
    fn ally_blocks_hitscan_and_allied_damage_is_disabled() {
        let (mut world, ids) = populated(Mode::RedVsBlue, 2);
        advance(&mut world, COUNTDOWN_TICKS + 1);
        let (a, ally, enemy) = (ids[0], ids[1], ids[2]);
        align(&mut world, a, enemy);
        world.players.get_mut(&ally).unwrap().snapshot.position = Vector3 {
            x: 5.0,
            y: 0.0,
            z: 0.0,
        };
        world.fire(a, fire(1, 1.0)).unwrap();
        advance(&mut world, 1);
        assert_eq!(world.players[&ally].snapshot.shield, 50);
        assert_eq!(world.players[&enemy].snapshot.shield, 50);
        assert_eq!(
            world.snapshot_v2().game.recent_shots[0].hit_player_id,
            Some(ally)
        );
        assert_eq!(world.snapshot_v2().game.recent_shots[0].applied_damage, 0);
    }

    #[test]
    fn red_vs_blue_and_deathmatch_end_at_their_distinct_score_limits() {
        for (mode, limit) in [(Mode::RedVsBlue, 20), (Mode::Deathmatch, 15)] {
            let (mut world, a, b) = running(mode);
            for sequence in 1..=limit {
                align(&mut world, a, b);
                let target = &mut world.players.get_mut(&b).unwrap().snapshot;
                target.health = 1;
                target.shield = 0;
                world.fire(a, fire(sequence, 1.0)).unwrap();
                advance(&mut world, 1);
                if sequence < limit {
                    advance(&mut world, 180);
                }
            }
            let game = world.snapshot_v2().game;
            assert_eq!(game.phase, Phase::Finished);
            assert_eq!(game.result.unwrap().winner_team_id, Some(1));
            assert_eq!(game.result.unwrap().reason, "score_limit");
            assert!(world.fire(a, fire(limit + 1, 1.0)).is_err());
        }
    }

    #[test]
    fn capture_three_flags_wins_and_enemy_flag_needs_own_flag_at_home() {
        let (mut world, a, b) = running(Mode::CaptureTheFlag);
        world.players.get_mut(&b).unwrap().snapshot.position = Vector3::default();
        for _ in 0..3 {
            world.players.get_mut(&a).unwrap().snapshot.position.x = 35.0;
            advance(&mut world, 1);
            assert_eq!(world.snapshot_v2().game.flags[1].carrier_id, Some(a));
            world.players.get_mut(&a).unwrap().snapshot.position.x = -35.0;
            advance(&mut world, 1);
        }
        assert_eq!(
            world.snapshot_v2().game.result.unwrap().winner_team_id,
            Some(1)
        );

        let (mut world, a, b) = running(Mode::CaptureTheFlag);
        world.players.get_mut(&a).unwrap().snapshot.position.x = 35.0;
        world.players.get_mut(&b).unwrap().snapshot.position.x = -35.0;
        advance(&mut world, 1);
        world.players.get_mut(&a).unwrap().snapshot.position.x = -35.0;
        world.players.get_mut(&b).unwrap().snapshot.position.x = 0.0;
        advance(&mut world, 1);
        assert_eq!(world.snapshot_v2().game.teams[0].score, 0);
        world.leave(b);
        assert!(matches!(
            world.snapshot_v2().game.flags[0].status,
            FlagStatus::Dropped
        ));
    }

    #[test]
    fn dropped_flag_auto_returns_and_friendly_return_precedes_capture() {
        let (mut world, ids) = populated(Mode::CaptureTheFlag, 2);
        advance(&mut world, COUNTDOWN_TICKS + 1);
        let (a, b) = (ids[0], ids[2]);
        world.players.get_mut(&a).unwrap().snapshot.position = Vector3 {
            x: 35.0,
            y: 0.0,
            z: 0.0,
        };
        advance(&mut world, 1);
        world.players.get_mut(&a).unwrap().snapshot.position = Vector3::default();
        world.leave(a);
        advance(&mut world, 899);
        assert!(matches!(
            world.snapshot_v2().game.flags[1].status,
            FlagStatus::Dropped
        ));
        advance(&mut world, 1);
        assert!(matches!(
            world.snapshot_v2().game.flags[1].status,
            FlagStatus::AtBase
        ));
        // Blue steals red, dies/disconnects at red's base; red returns it immediately.
        world.players.get_mut(&b).unwrap().snapshot.position = Vector3 {
            x: -35.0,
            y: 0.0,
            z: 0.0,
        };
        advance(&mut world, 1);
        world.leave(b);
        advance(&mut world, 1);
        assert!(matches!(
            world.snapshot_v2().game.flags[0].status,
            FlagStatus::AtBase
        ));
    }

    #[test]
    fn battle_royale_zone_bypasses_shield_and_never_respawns_players() {
        let (mut world, a, b) = running(Mode::BattleRoyale);
        world.players.get_mut(&a).unwrap().snapshot.position = Vector3::default();
        world.players.get_mut(&b).unwrap().snapshot.position = Vector3 {
            x: 49.0,
            y: 0.0,
            z: 0.0,
        };
        advance(&mut world, 60);
        assert_eq!(world.players[&b].snapshot.health, 90);
        assert_eq!(world.players[&b].snapshot.shield, 50);
        advance(&mut world, 540);
        assert_eq!(world.players[&b].snapshot.health, 0);
        assert_eq!(
            world.snapshot_v2().game.result.unwrap().winner_team_id,
            Some(1)
        );
        assert!(world.snapshot_v2().game.zone.unwrap().radius < 45.0);
        let final_radius = world.snapshot_v2().game.zone.unwrap().radius;
        advance(&mut world, 600);
        assert_eq!(world.players[&b].snapshot.health, 0);
        assert_eq!(world.snapshot_v2().game.zone.unwrap().radius, final_radius);
    }

    #[test]
    fn simultaneous_royale_shots_can_eliminate_both_teams() {
        let (mut world, a, b) = running(Mode::BattleRoyale);
        align(&mut world, a, b);
        for id in [a, b] {
            let p = &mut world.players.get_mut(&id).unwrap().snapshot;
            p.health = 1;
            p.shield = 0;
        }
        world.fire(a, fire(1, 1.0)).unwrap();
        world.fire(b, fire(1, -1.0)).unwrap();
        advance(&mut world, 1);
        let result = world.snapshot_v2().game.result.unwrap();
        assert_eq!(result.winner_team_id, None);
        assert_eq!(result.reason, "mutual_elimination");
    }

    #[test]
    fn timeout_draw_and_disconnect_forfeit_are_authoritative() {
        let (mut world, _, _) = running(Mode::Deathmatch);
        advance(&mut world, 300 * 60);
        let result = world.snapshot_v2().game.result.unwrap();
        assert_eq!(result.winner_team_id, None);
        assert_eq!(result.reason, "time_limit");
        let (mut world, _, b) = running(Mode::RedVsBlue);
        world.leave(b);
        advance(&mut world, 1);
        let result = world.snapshot_v2().game.result.unwrap();
        assert_eq!(result.winner_team_id, Some(1));
        assert_eq!(result.reason, "forfeit");
    }
}
