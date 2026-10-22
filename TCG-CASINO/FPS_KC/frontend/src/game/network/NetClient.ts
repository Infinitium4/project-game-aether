import type { ClientMessage, CreateMatch, MatchInfo, ServerMessage, Snapshot, Vector3 } from './protocol';
import { accountServer, issueTicket } from '../../shared/accounts';

const JOIN_TIMEOUT_MS = 6000;
const PING_EVERY_MS = 2000;
const URL_KEY = 'kc-arena.server.v1';

/**
 * Adresse du serveur : celle mémorisée, sinon, en développement (Vite), la machine qui sert la
 * page sur le port 3000 ; en production, la page est servie par Caddy qui relaie /api vers le
 * serveur : on utilise donc sa propre origine.
 */
export function defaultServerUrl(): string {
  try {
    const saved = localStorage.getItem(URL_KEY);
    if (saved) return saved;
  } catch {
    /* stockage indisponible */
  }
  if (typeof location === 'undefined' || !location.hostname) return 'http://127.0.0.1:3000';
  return import.meta.env.DEV ? `http://${location.hostname}:3000` : location.origin;
}

export function saveServerUrl(url: string): void {
  try {
    localStorage.setItem(URL_KEY, url);
  } catch {
    /* stockage indisponible */
  }
}

export class NetError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
  }
}

const trimUrl = (url: string): string => url.trim().replace(/\/+$/, '');

async function http<T>(base: string, path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${trimUrl(base)}${path}`, init);
  } catch {
    throw new NetError('unreachable', 'Serveur injoignable. Est-il lancé (cargo run) ?');
  }
  const body = (await res.json().catch(() => null)) as { error?: { code: string; message: string } } | T | null;
  if (!res.ok) {
    const err = (body as { error?: { code: string; message: string } } | null)?.error;
    throw new NetError(err?.code ?? `http_${res.status}`, err?.message ?? `Erreur HTTP ${res.status}`);
  }
  return body as T;
}

export async function listMatches(base: string): Promise<MatchInfo[]> {
  return (await http<{ matches: MatchInfo[] }>(base, '/api/v2/matches')).matches;
}

export async function createMatch(base: string, req: CreateMatch, token?: string): Promise<MatchInfo> {
  return http<MatchInfo>(token !== undefined ? accountServer(base) : base, '/api/v2/matches', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token !== undefined ? { 'X-FPS-Browser-Session': '1' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    credentials: 'include',
    redirect: 'error',
    body: JSON.stringify(req),
  });
}

type SnapshotListener = (snapshot: Snapshot) => void;

/**
 * Connexion WebSocket v2 : rejoint une partie, envoie entrées / tirs / rechargements et relaie
 * les snapshots. Le serveur est autoritaire ; ce client ne transmet que des intentions.
 */
export class NetClient {
  playerId = '';
  tickHz = 60;
  snapshotHz = 20;
  /** dernier aller-retour mesuré (ms), 0 tant qu'aucun pong */
  rttMs = 0;
  private ws: WebSocket | null = null;
  private inputSeq = 0;
  private shotSeq = 0;
  private pingTimer = 0;
  private pingSentAt = new Map<number, number>();
  private pingNonce = 0;
  private snapshotListeners = new Set<SnapshotListener>();
  private closeListeners = new Set<(reason: string) => void>();
  private errorListeners = new Set<(code: string, message: string) => void>();
  private closed = false;

  constructor(private readonly baseUrl: string, private readonly token?: string) {}

  onSnapshot(fn: SnapshotListener): () => void {
    this.snapshotListeners.add(fn);
    return () => this.snapshotListeners.delete(fn);
  }

  onClose(fn: (reason: string) => void): () => void {
    this.closeListeners.add(fn);
    return () => this.closeListeners.delete(fn);
  }

  /** Erreurs non fatales du serveur (tir refusé, cadence…). */
  onError(fn: (code: string, message: string) => void): () => void {
    this.errorListeners.add(fn);
    return () => this.errorListeners.delete(fn);
  }

  /** Ouvre la socket, attend `hello`, envoie `join` et renvoie le snapshot initial. */
  async join(matchId: string, displayName: string, teamId?: number): Promise<Snapshot> {
    const ticket = this.token !== undefined ? (await issueTicket(this.baseUrl, this.token)).ticket : undefined;
    const wsUrl = `${trimUrl(this.baseUrl).replace(/^http/, 'ws')}/api/v2/ws`;
    return new Promise<Snapshot>((resolve, reject) => {
      let settled = false;
      const fail = (e: NetError): void => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        this.close();
        reject(e);
      };
      const timer = window.setTimeout(() => fail(new NetError('timeout', 'Le serveur ne répond pas.')), JOIN_TIMEOUT_MS);

      let ws: WebSocket;
      try {
        ws = new WebSocket(wsUrl);
      } catch {
        fail(new NetError('unreachable', 'Adresse du serveur invalide.'));
        return;
      }
      this.ws = ws;
      ws.onerror = () => fail(new NetError('unreachable', 'Serveur injoignable.'));
      ws.onclose = (e) => {
        if (!settled) fail(new NetError('closed', e.reason || 'Connexion refusée par le serveur.'));
        else this.handleClose(e.reason || 'Connexion fermée.');
      };
      ws.onmessage = (ev) => {
        if (typeof ev.data !== 'string') return;
        let msg: ServerMessage;
        try {
          msg = JSON.parse(ev.data) as ServerMessage;
        } catch {
          return;
        }
        if (msg.protocol_version !== 2) return;
        switch (msg.type) {
          case 'hello':
            this.playerId = msg.player_id;
            if (ticket) { this.send({ type: 'authenticate', ticket }); break; }
            this.send({ type: 'join', match_id: matchId, display_name: displayName, ...(teamId ? { team_id: teamId } : {}) });
            break;
          case 'authenticated':
            if (!ticket || msg.player_id !== this.playerId) { fail(new NetError('unauthorized', 'Identité de connexion invalide.')); break; }
            this.send({ type: 'join', match_id: matchId, display_name: displayName, ...(teamId ? { team_id: teamId } : {}) });
            break;
          case 'joined':
            this.playerId = msg.player_id;
            this.tickHz = msg.tick_hz;
            this.snapshotHz = msg.snapshot_hz;
            if (!settled) {
              settled = true;
              window.clearTimeout(timer);
              this.startPing();
              resolve(msg.snapshot);
            }
            break;
          case 'snapshot':
            this.snapshotListeners.forEach((l) => l(msg.snapshot));
            break;
          case 'pong': {
            const sent = this.pingSentAt.get(msg.nonce);
            if (sent !== undefined) {
              this.rttMs = performance.now() - sent;
              this.pingSentAt.delete(msg.nonce);
            }
            break;
          }
          case 'error':
            if (!settled) fail(new NetError(msg.error.code, joinErrorText(msg.error.code, msg.error.message)));
            else this.errorListeners.forEach((l) => l(msg.error.code, msg.error.message));
            break;
          default:
            break;
        }
      };
    });
  }

  /** Intention de déplacement en axes monde ; `jump` est une demande ponctuelle. */
  sendInput(moveX: number, moveZ: number, jump: boolean): void {
    this.send({ type: 'input', sequence: ++this.inputSeq, move_x: moveX, move_z: moveZ, jump });
  }

  /** Tir : `direction` = direction de visée normalisée. */
  fire(direction: Vector3, weapon?: string, rarity?: string): void {
    this.send({ type: 'fire', shot_sequence: ++this.shotSeq, direction: { x: direction.x, y: direction.y, z: direction.z }, ...(weapon ? { weapon, rarity } : {}) });
  }

  reload(): void {
    this.send({ type: 'reload' });
  }

  startMatch(): void {
    this.send({ type: 'start_match' });
  }

  leave(): void {
    this.send({ type: 'leave' });
    this.close();
  }

  close(): void {
    this.closed = true;
    window.clearInterval(this.pingTimer);
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) ws.close(1000);
    }
    this.snapshotListeners.clear();
    this.errorListeners.clear();
  }

  private handleClose(reason: string): void {
    if (this.closed) return;
    this.closed = true;
    window.clearInterval(this.pingTimer);
    this.closeListeners.forEach((l) => l(reason));
  }

  private startPing(): void {
    this.pingTimer = window.setInterval(() => {
      const nonce = ++this.pingNonce;
      this.pingSentAt.set(nonce, performance.now());
      if (this.pingSentAt.size > 8) this.pingSentAt.delete(this.pingSentAt.keys().next().value!);
      this.send({ type: 'ping', nonce });
    }, PING_EVERY_MS);
  }

  private send(msg: { type: ClientMessage['type'] } & Record<string, unknown>): void {
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify({ protocol_version: 2, ...msg }));
  }
}

function joinErrorText(code: string, fallback: string): string {
  switch (code) {
    case 'unauthorized': return 'Session expirée ou révoquée. Reconnecte-toi.';
    case 'account_already_joined': return 'Ton compte a déjà rejoint cette partie.';
    case 'match_full': return 'Partie pleine.';
    case 'team_full': return 'Cette équipe est pleine.';
    case 'match_locked': return 'La partie a déjà commencé.';
    case 'not_found': return 'Partie introuvable (expirée ?).';
    case 'invalid_name': return 'Pseudo refusé par le serveur.';
    default: return fallback;
  }
}
