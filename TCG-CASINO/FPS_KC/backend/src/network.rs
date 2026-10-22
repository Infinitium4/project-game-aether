use std::{collections::VecDeque, future::pending, sync::Arc, time::Duration};

use axum::extract::ws::{CloseFrame, Message, WebSocket, close_code};
use futures_util::{SinkExt, StreamExt, stream::SplitSink};
use serde::Serialize;
use tokio::{
    sync::OwnedSemaphorePermit,
    time::{Instant, MissedTickBehavior, timeout},
};
use uuid::Uuid;

use crate::{
    auth::SocketAccount,
    domain::{
        ClientMessage, Input, MAX_MESSAGE_BYTES, MAX_MESSAGES_PER_SECOND, MAX_SAFE_INTEGER,
        ServerEvent, WireError,
    },
    game::{ClientMessageV2, Envelope, Fire, GameEvent},
    lobby::{AppState, Membership},
};

const WRITE_TIMEOUT: Duration = Duration::from_secs(2);
const IDLE_TIMEOUT: Duration = Duration::from_secs(15);
const HEARTBEAT_PERIOD: Duration = Duration::from_secs(5);

type Writer = SplitSink<WebSocket, Message>;

enum Command {
    Authenticate(String),
    Join {
        match_id: Uuid,
        display_name: String,
        team_id: Option<u8>,
    },
    Input(Input),
    Leave,
    Ping(u64),
    Fire(Fire),
    Reload,
    StartMatch,
}

#[derive(Serialize)]
#[serde(untagged)]
enum Reply {
    Standard(ServerEvent),
    Game(Box<GameEvent>),
}

impl Reply {
    fn game(event: GameEvent) -> Self {
        Self::Game(Box::new(event))
    }
}

fn decode(text: &str, version: u16) -> Result<(u16, Command), serde_json::Error> {
    if version == 1 {
        let message: ClientMessage = serde_json::from_str(text)?;
        let received_version = message.version();
        let command = match message {
            ClientMessage::Join {
                match_id,
                display_name,
                ..
            } => Command::Join {
                match_id,
                display_name,
                team_id: None,
            },
            ClientMessage::Input {
                sequence,
                move_x,
                move_z,
                jump,
                ..
            } => Command::Input(Input {
                sequence,
                move_x,
                move_z,
                jump,
            }),
            ClientMessage::Leave { .. } => Command::Leave,
            ClientMessage::Ping { nonce, .. } => Command::Ping(nonce),
        };
        Ok((received_version, command))
    } else {
        let message: ClientMessageV2 = serde_json::from_str(text)?;
        let received_version = message.version();
        let command = match message {
            ClientMessageV2::Authenticate { ticket, .. } => Command::Authenticate(ticket),
            ClientMessageV2::Join {
                match_id,
                display_name,
                team_id,
                ..
            } => Command::Join {
                match_id,
                display_name,
                team_id,
            },
            ClientMessageV2::Input {
                sequence,
                move_x,
                move_z,
                jump,
                ..
            } => Command::Input(Input {
                sequence,
                move_x,
                move_z,
                jump,
            }),
            ClientMessageV2::Leave { .. } => Command::Leave,
            ClientMessageV2::Ping { nonce, .. } => Command::Ping(nonce),
            ClientMessageV2::Fire {
                shot_sequence,
                direction,
                weapon,
                rarity,
                ..
            } => Command::Fire(Fire {
                shot_sequence,
                direction,
                weapon,
                rarity,
            }),
            ClientMessageV2::Reload { .. } => Command::Reload,
            ClientMessageV2::StartMatch { .. } => Command::StartMatch,
        };
        Ok((received_version, command))
    }
}

struct MessageBudget {
    times: VecDeque<Instant>,
}

impl MessageBudget {
    fn new() -> Self {
        Self {
            times: VecDeque::with_capacity(MAX_MESSAGES_PER_SECOND),
        }
    }

    fn accept(&mut self, now: Instant) -> bool {
        while self
            .times
            .front()
            .is_some_and(|t| now.saturating_duration_since(*t) >= Duration::from_secs(1))
        {
            self.times.pop_front();
        }
        if self.times.len() >= MAX_MESSAGES_PER_SECOND {
            return false;
        }
        self.times.push_back(now);
        true
    }
}

pub async fn session(
    socket: WebSocket,
    state: AppState,
    _permit: OwnedSemaphorePermit,
    version: u16,
    secure: bool,
) {
    let player_id = Uuid::new_v4();
    let (mut writer, mut reader) = socket.split();
    let mut shutdown = state.shutdown_signal();
    if *shutdown.borrow() {
        close(&mut writer, close_code::AWAY, "Server stopping").await;
        return;
    }
    if !send_event(
        &mut writer,
        version,
        ServerEvent::Hello {
            player_id,
            identity: "temporary",
            max_message_bytes: MAX_MESSAGE_BYTES,
            max_messages_per_second: MAX_MESSAGES_PER_SECOND,
        },
    )
    .await
    {
        return;
    }
    tracing::info!(%player_id, active_connections = state.config().max_connections - state.connections().available_permits(), "socket connected");
    let mut membership: Option<Membership> = None;
    let mut account: Option<SocketAccount> = None;
    let mut budget = MessageBudget::new();
    let mut last_activity = Instant::now();
    let authentication_deadline = Instant::now() + Duration::from_secs(5);
    let mut heartbeat =
        tokio::time::interval_at(Instant::now() + HEARTBEAT_PERIOD, HEARTBEAT_PERIOD);
    heartbeat.set_missed_tick_behavior(MissedTickBehavior::Skip);
    let mut ping: Option<(Vec<u8>, Instant)> = None;
    let mut ping_sequence = 0_u64;
    loop {
        if *shutdown.borrow() {
            close(&mut writer, close_code::AWAY, "Server stopping").await;
            break;
        }
        if account.as_ref().is_some_and(|account| {
            *account.revoked.borrow() || account.session.expires_at <= chrono::Utc::now()
        }) {
            close(
                &mut writer,
                close_code::POLICY,
                "Session expired or revoked",
            )
            .await;
            break;
        }
        let mut closed = membership.as_ref().map(|m| m.room.closed.subscribe());
        tokio::select! {
            _ = tokio::time::sleep_until(authentication_deadline), if version == 2 && state.account_required() && account.is_none() => {
                close(&mut writer, close_code::POLICY, "Authentication deadline exceeded").await;
                break;
            },
            _ = shutdown.changed() => { close(&mut writer, close_code::AWAY, "Server stopping").await; break; },
            _ = room_closed(&mut closed) => { close(&mut writer,close_code::AWAY,"Salon fermé par l’administration").await;break; },
            _ = next_revocation(&mut account) => { close(&mut writer, close_code::POLICY, "Session expired or revoked").await; break; },
            _ = tokio::time::sleep_until(last_activity + IDLE_TIMEOUT) => {
                close(&mut writer, close_code::POLICY, "Connection idle").await;
                break;
            },
            _ = heartbeat.tick() => {
                if let Some(account) = &account {
                    let valid = timeout(Duration::from_secs(3), state.auth().expect("authenticated socket has auth").session_valid(&account.session)).await;
                    if !matches!(valid, Ok(Ok(true))) {
                        close(&mut writer, close_code::POLICY, "Session unavailable or revoked").await;
                        break;
                    }
                }
                // Keep the outstanding ping until matched, so a very slow peer cannot
                // refresh its idle deadline with arbitrary or obsolete control pongs.
                if ping.is_none() {
                    ping_sequence += 1;
                    let bytes = ping_sequence.to_be_bytes().to_vec();
                    if !send_raw(&mut writer, Message::Ping(bytes.clone().into())).await { break; }
                    ping = Some((bytes, Instant::now()));
                }
            },
            snapshot = next_snapshot(&mut membership) => {
                if let Some(json) = snapshot
                    && !send_raw(&mut writer, Message::Text(json.as_ref().into())).await { break; }
            },
            incoming = reader.next() => {
                let Some(incoming) = incoming else { break; };
                let message = match incoming {
                    Ok(message) => message,
                    Err(error) => { tracing::debug!(%player_id, %error, "socket read failed"); break; }
                };
                if !budget.accept(Instant::now()) {
                    send_error(&mut writer, version, WireError::new("rate_limited", "Message rate exceeded")).await;
                    close(&mut writer, close_code::POLICY, "Message rate exceeded").await;
                    break;
                }
                match message {
                    Message::Text(text) => {
                        let (received_version, command) = match decode(&text, version) {
                            Ok(command) => command,
                            Err(_) => {
                                if !send_error(&mut writer, version, WireError::new("invalid_message", "Invalid JSON, message type or fields")).await { break; }
                                continue;
                            }
                        };
                        if received_version != version {
                            send_error(&mut writer, version, WireError::new("unsupported_version", "Protocol version must match the WebSocket URL")).await;
                            close(&mut writer, close_code::POLICY, "Unsupported protocol version").await;
                            break;
                        }
                        last_activity = Instant::now();
                        let event = if let Command::Authenticate(ticket) = command {
                            authenticate(&state, &mut account, &membership, ticket, player_id, secure).await.map(Some)
                        } else {
                            if account.as_ref().is_some_and(|account| *account.revoked.borrow() || account.session.expires_at <= chrono::Utc::now()) {
                                close(&mut writer, close_code::POLICY, "Session expired or revoked").await;
                                break;
                            }
                            handle_command(&state, player_id, &mut membership, command, version, account.as_ref())
                        };
                        match event {
                            Ok(Some(event)) => if !send_event(&mut writer, version, event).await { break; },
                            Err(error) => if !send_error(&mut writer, version, error).await { break; },
                            Ok(None) => {},
                        }
                    },
                    Message::Pong(bytes) => {
                        if let Some((expected, sent)) = &ping
                            && bytes.as_ref() == expected.as_slice() {
                                tracing::debug!(%player_id, rtt_us = sent.elapsed().as_micros(), "socket latency");
                                last_activity = Instant::now();
                                ping = None;
                            }
                    },
                    Message::Ping(_) => {
                        // tungstenite queues the control pong; flushing it is bounded.
                        if !matches!(timeout(WRITE_TIMEOUT, writer.flush()).await, Ok(Ok(()))) { break; }
                    },
                    Message::Binary(_) => { close(&mut writer, close_code::UNSUPPORTED, "JSON text messages required").await; break; },
                    Message::Close(_) => {
                        let _ = timeout(WRITE_TIMEOUT, writer.flush()).await;
                        break;
                    },
                }
            }
        }
    }
    drop(membership);
    // Let the peer acknowledge our close frame before dropping TCP. Otherwise Windows
    // can reset a connection with a queued pong and hide the policy close from clients.
    let _ = timeout(WRITE_TIMEOUT, async {
        while let Some(Ok(message)) = reader.next().await {
            if matches!(message, Message::Close(_)) {
                break;
            }
        }
    })
    .await;
    tracing::info!(%player_id, "socket disconnected");
}

fn handle_command(
    state: &AppState,
    player_id: Uuid,
    membership: &mut Option<Membership>,
    command: Command,
    version: u16,
    account: Option<&SocketAccount>,
) -> Result<Option<Reply>, WireError> {
    match command {
        Command::Authenticate(_) => unreachable!("authentication is handled asynchronously"),
        Command::Join {
            match_id,
            display_name,
            team_id,
        } => {
            if membership.is_some() {
                return Err(WireError::new(
                    "already_joined",
                    "Leave the current match first",
                ));
            }
            if version == 2 {
                let (joined, snapshot) =
                    state.join_game_as(match_id, player_id, display_name, team_id, account)?;
                *membership = Some(joined);
                return Ok(Some(Reply::game(GameEvent::Joined {
                    player_id,
                    tick_hz: state.config().tick_hz,
                    snapshot_hz: state.config().snapshot_hz,
                    snapshot,
                })));
            }
            let (joined, snapshot) = state.join(match_id, player_id, display_name)?;
            *membership = Some(joined);
            Ok(Some(Reply::Standard(ServerEvent::Joined {
                player_id,
                tick_hz: state.config().tick_hz,
                snapshot_hz: state.config().snapshot_hz,
                snapshot,
            })))
        }
        Command::Input(input) => {
            let joined = membership
                .as_ref()
                .ok_or(WireError::new("not_joined", "Join a match first"))?;
            joined
                .room
                .world
                .lock()
                .expect("world lock poisoned")
                .input(player_id, input, Instant::now())?;
            Ok(None)
        }
        Command::Leave => {
            let joined = membership
                .take()
                .ok_or(WireError::new("not_joined", "Join a match first"))?;
            let match_id = joined.room.id;
            drop(joined);
            Ok(Some(Reply::Standard(ServerEvent::Left { match_id })))
        }
        Command::Ping(nonce) => {
            if nonce > MAX_SAFE_INTEGER {
                return Err(WireError::new(
                    "invalid_message",
                    "Nonce must be a safe integer",
                ));
            }
            Ok(Some(Reply::Standard(ServerEvent::Pong { nonce })))
        }
        Command::Fire(fire) => {
            let joined = membership
                .as_ref()
                .ok_or(WireError::new("not_joined", "Join a match first"))?;
            joined
                .room
                .world
                .lock()
                .expect("world lock poisoned")
                .fire(player_id, fire)?;
            Ok(None)
        }
        Command::Reload => {
            let joined = membership
                .as_ref()
                .ok_or(WireError::new("not_joined", "Join a match first"))?;
            joined
                .room
                .world
                .lock()
                .expect("world lock poisoned")
                .reload(player_id)?;
            Ok(None)
        }
        Command::StartMatch => {
            let joined = membership
                .as_ref()
                .ok_or(WireError::new("not_joined", "Join a match first"))?;
            joined
                .room
                .world
                .lock()
                .expect("world lock poisoned")
                .start_match(player_id)?;
            Ok(None)
        }
    }
}

async fn authenticate(
    state: &AppState,
    account: &mut Option<SocketAccount>,
    membership: &Option<Membership>,
    ticket: String,
    player_id: Uuid,
    secure: bool,
) -> Result<Reply, WireError> {
    if account.is_some() {
        return Err(WireError::new(
            "already_authenticated",
            "Socket is already authenticated",
        ));
    }
    if membership.is_some() {
        return Err(WireError::new(
            "already_joined",
            "Authenticate before joining a match",
        ));
    }
    let auth = state.auth().ok_or(WireError::new(
        "auth_unavailable",
        "PostgreSQL account storage is not configured",
    ))?;
    if !secure {
        return Err(WireError::new(
            "https_required",
            "Use a secure WebSocket or localhost SSH tunnel",
        ));
    }
    let identity = auth.consume_ticket(&ticket).await?;
    let event = Reply::game(GameEvent::Authenticated {
        player_id,
        user_id: identity.session.user_id,
        display_name: identity.profile.display_name.clone(),
    });
    *account = Some(identity);
    Ok(event)
}

async fn room_closed(closed: &mut Option<tokio::sync::watch::Receiver<bool>>) {
    if let Some(closed) = closed {
        if *closed.borrow() {
            return;
        }
        let _ = closed.changed().await;
    } else {
        pending::<()>().await;
    }
}

async fn next_revocation(account: &mut Option<SocketAccount>) {
    match account {
        Some(account) => {
            let _ = account.revoked.changed().await;
        }
        None => pending().await,
    }
}

async fn next_snapshot(membership: &mut Option<Membership>) -> Option<Arc<str>> {
    match membership {
        Some(joined) => {
            if joined.snapshots.changed().await.is_err() {
                return pending().await;
            }
            joined.snapshots.borrow_and_update().clone()
        }
        None => pending().await,
    }
}

async fn send_event(writer: &mut Writer, version: u16, event: impl Serialize) -> bool {
    match serde_json::to_string(&Envelope {
        protocol_version: version,
        event,
    }) {
        Ok(json) => send_raw(writer, Message::Text(json.into())).await,
        Err(error) => {
            tracing::error!(%error, "message serialization failed");
            false
        }
    }
}

async fn send_error(writer: &mut Writer, version: u16, error: WireError) -> bool {
    tracing::debug!(code = error.code, "command rejected");
    send_event(writer, version, ServerEvent::Error { error }).await
}

async fn send_raw(writer: &mut Writer, message: Message) -> bool {
    matches!(
        timeout(WRITE_TIMEOUT, writer.send(message)).await,
        Ok(Ok(()))
    )
}

async fn close(writer: &mut Writer, code: u16, reason: &'static str) {
    send_raw(
        writer,
        Message::Close(Some(CloseFrame {
            code,
            reason: reason.into(),
        })),
    )
    .await;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sliding_window_bounds_floods_across_second_boundaries() {
        let mut budget = MessageBudget::new();
        let now = Instant::now();
        for _ in 0..MAX_MESSAGES_PER_SECOND {
            assert!(budget.accept(now));
        }
        assert!(!budget.accept(now + Duration::from_millis(999)));
        assert!(budget.accept(now + Duration::from_secs(1)));
    }
}
