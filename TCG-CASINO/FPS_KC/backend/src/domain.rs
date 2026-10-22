use serde::{Deserialize, Serialize};
use uuid::Uuid;

pub const PROTOCOL_VERSION: u16 = 1;
pub const MAX_SAFE_INTEGER: u64 = 9_007_199_254_740_991;
pub const MAX_MESSAGE_BYTES: usize = 2048;
pub const MAX_MESSAGES_PER_SECOND: usize = 120;

#[derive(Clone, Copy, Debug, Default, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Vector3 {
    pub x: f32,
    pub y: f32,
    pub z: f32,
}

#[derive(Clone, Debug, Serialize)]
pub struct PlayerSnapshot {
    pub player_id: Uuid,
    pub display_name: String,
    pub position: Vector3,
    pub velocity: Vector3,
    pub grounded: bool,
    pub health: u16,
    pub shield: u16,
    pub ammo: u16,
    pub last_processed_sequence: u64,
}

#[derive(Clone, Debug, Serialize)]
pub struct Snapshot {
    pub match_id: Uuid,
    pub tick: u64,
    pub server_time_ms: u64,
    pub players: Vec<PlayerSnapshot>,
}

#[derive(Debug, Serialize)]
pub struct MatchInfo {
    pub match_id: Uuid,
    pub name: String,
    pub min_players: u8,
    /// `null` : pas de limite haute.
    pub max_players: Option<u8>,
    pub player_count: usize,
    pub status: &'static str,
    pub tick_hz: u32,
    pub snapshot_hz: u32,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CreateMatch {
    pub name: String,
    #[serde(default = "default_capacity")]
    pub max_players: u8,
}

fn default_capacity() -> u8 {
    8
}

#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Input {
    pub sequence: u64,
    pub move_x: f32,
    pub move_z: f32,
    pub jump: bool,
}

impl Input {
    pub fn validate(&self) -> Result<(), WireError> {
        if self.sequence == 0 || self.sequence > MAX_SAFE_INTEGER {
            return Err(WireError::new(
                "invalid_sequence",
                "Sequence must be a positive safe integer",
            ));
        }
        if !self.move_x.is_finite()
            || !self.move_z.is_finite()
            || !(-1.0..=1.0).contains(&self.move_x)
            || !(-1.0..=1.0).contains(&self.move_z)
        {
            return Err(WireError::new(
                "invalid_message",
                "Movement axes must be finite and in [-1, 1]",
            ));
        }
        Ok(())
    }
}

#[derive(Debug, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
pub enum ClientMessage {
    Join {
        protocol_version: u16,
        match_id: Uuid,
        display_name: String,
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
}

impl ClientMessage {
    pub fn version(&self) -> u16 {
        match self {
            Self::Join {
                protocol_version, ..
            }
            | Self::Input {
                protocol_version, ..
            }
            | Self::Leave { protocol_version }
            | Self::Ping {
                protocol_version, ..
            } => *protocol_version,
        }
    }
}

#[derive(Debug, Serialize)]
pub struct ServerMessage {
    pub protocol_version: u16,
    #[serde(flatten)]
    pub event: ServerEvent,
}

impl ServerMessage {
    pub fn new(event: ServerEvent) -> Self {
        Self {
            protocol_version: PROTOCOL_VERSION,
            event,
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ServerEvent {
    Hello {
        player_id: Uuid,
        identity: &'static str,
        max_message_bytes: usize,
        max_messages_per_second: usize,
    },
    Joined {
        player_id: Uuid,
        tick_hz: u32,
        snapshot_hz: u32,
        snapshot: Snapshot,
    },
    Snapshot {
        snapshot: Snapshot,
    },
    Left {
        match_id: Uuid,
    },
    Pong {
        nonce: u64,
    },
    Error {
        error: WireError,
    },
}

#[derive(Clone, Copy, Debug, Serialize)]
pub struct WireError {
    pub code: &'static str,
    pub message: &'static str,
}

impl WireError {
    pub const fn new(code: &'static str, message: &'static str) -> Self {
        Self { code, message }
    }
}

pub fn validate_name(name: &str, max: usize) -> Result<(), WireError> {
    if name.is_empty()
        || name.chars().count() > max
        || name.trim() != name
        || name.chars().any(char::is_control)
    {
        return Err(WireError::new(
            "invalid_name",
            "Name must be nonempty, trimmed, within length limits, without control characters",
        ));
    }
    Ok(())
}
