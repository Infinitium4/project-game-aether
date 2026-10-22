import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { createMatch, defaultServerUrl, listMatches, NetClient, NetError } from '../game/network/NetClient';
import type { MatchInfo, Snapshot } from '../game/network/protocol';
import type { SignedIn } from '../shared/accounts';
import type { Skin } from '../shared/profile';
import { ARENAS, FORMATS, MODES, loadLobbyChoice, matchingLobbies, saveLobbyChoice, type LobbyChoice } from '../shared/lobby';
import { LobbyPreview } from './LobbyPreview';
import { loadEconomy, type Economy, unlockedTier } from '../shared/cosmetics';
import type { CosmeticTab } from './BattlePassScreen';

export interface Session { client: NetClient; initial: Snapshot }
export interface LobbyActions {
  skin?: Skin | null;
  message?: string;
  logoutBusy?: boolean;
  onAccount?(): void;
  onAdmin?():void;
  onSettings?(): void;
  onLogout?(): void;
  onCosmetics?(tab: CosmeticTab): void;
}
interface Props extends LobbyActions {
  pseudo: string;
  account?: SignedIn | null;
  onStart(session: Session): void;
  onBack?(): void;
}
type Stage = { kind: 'idle' } | { kind: 'searching' } | { kind: 'waiting'; client: NetClient; snapshot: Snapshot };

function ModeIcon({ mode }: { mode: LobbyChoice['mode'] }) {
  return <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    {mode === 'capture_the_flag' ? <><path d="M8 28V5m0 1h17l-5 6 5 6H8M3 28h10" /></>
      : mode === 'red_vs_blue' ? <><path d="m6 4 22 22-3 3L3 7Zm20 0L4 26l3 3L29 7Z" /><path d="m3 23 6 6m14-26 6 6" /></>
      : <><circle cx="16" cy="16" r="10" /><circle cx="16" cy="16" r="3" /><path d="M16 1v7m0 16v7M1 16h7m16 0h7" /></>}
  </svg>;
}

/** Shared map/mode selection, authenticated room membership and a server-authorized manual start. */
export function Matchmaking({ pseudo, account, skin = null, message, logoutBusy, onStart, onBack, onAccount, onSettings, onLogout, onCosmetics, onAdmin }: Props) {
  const [economy, setEconomy] = useState<Economy | null>(null);
  const [choice, setChoice] = useState(loadLobbyChoice);
  const [stage, setStage] = useState<Stage>({ kind: 'idle' });
  const [rooms, setRooms] = useState<MatchInfo[]>([]);
  const [team, setTeam] = useState(0);
  const [error, setError] = useState('');
  const [launching, setLaunching] = useState(false);
  const [roomsLoading, setRoomsLoading] = useState(true);
  const generation = useRef(0);
  const clientRef = useRef<NetClient | null>(null);
  const offs = useRef<Array<() => void>>([]);
  const handedOver = useRef(false);
  const waitingKey = useRef('');
  const onStartRef = useRef(onStart); onStartRef.current = onStart;
  const server = account?.serverUrl ?? defaultServerUrl();
  const busy = stage.kind !== 'idle';
  const mode = MODES.find(mode => mode.id === choice.mode)!;
  const arena = ARENAS.find(map => map.id === choice.mapId)!;
  const format = FORMATS.find(format => format.size === choice.squadSize)!;
  const available = matchingLobbies(rooms, choice);
  const waiting = stage.kind === 'waiting' ? stage : null;
  const roster = waiting?.snapshot.game.roster.filter(player => player.connected) ?? [];
  const me = roster.find(player => player.player_id === waiting?.client.playerId);
  const myTeam = roster.filter(player => player.team_id === me?.team_id);
  const host = waiting?.snapshot.game.host_player_id === waiting?.client.playerId && !!waiting;
  const canStart = new Set(roster.map(player => player.team_id)).size >= 2;
  const countdown = waiting?.snapshot.game.phase === 'countdown'
    ? Math.max(0, Math.ceil(((waiting.snapshot.game.countdown_ends_at_ms ?? 0) - waiting.snapshot.server_time_ms) / 1000)) : null;
  const names = new Map(waiting?.snapshot.players.map(player => [player.player_id, player.display_name]) ?? []);

  useEffect(() => {
    if (!account) return;
    let active = true, inFlight = false;
    const refresh = async () => {
      if (document.hidden || inFlight) return;
      inFlight = true;
      try { const next = await loadEconomy(account); if (active) setEconomy(next); }
      catch { /* The wallet screen provides the actionable error. */ }
      finally { inFlight = false; }
    };
    const onVisible = () => { if (!document.hidden) void refresh(); };
    void refresh(); document.addEventListener('visibilitychange', onVisible);
    const timer = window.setInterval(refresh, 15000);
    return () => { active = false; window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [account]);

  useEffect(() => { saveLobbyChoice(choice); }, [choice]);
  useEffect(() => () => {
    generation.current++;
    offs.current.forEach(off => off());
    if (!handedOver.current) clientRef.current?.leave();
  }, []);
  useEffect(() => {
    if (stage.kind !== 'idle') return;
    let active = true, inFlight = false;
    const refresh = async () => {
      if (document.hidden || inFlight) return;
      inFlight = true;
      try { const rooms = await listMatches(server); if (active) setRooms(rooms); }
      catch { /* The join action gives the actionable connection error. */ }
      finally { inFlight = false; if (active) setRoomsLoading(false); }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 4000);
    const onVisible = () => { if (!document.hidden) void refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { active = false; window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [server, stage.kind]);
  useEffect(() => {
    if (!launching) return;
    const timer = window.setTimeout(() => { setLaunching(false); setError('Le lancement n’a pas été confirmé. Réessaie.'); }, 6000);
    return () => window.clearTimeout(timer);
  }, [launching]);

  const cancel = () => {
    generation.current++;
    offs.current.forEach(off => off()); offs.current = [];
    clientRef.current?.leave(); clientRef.current = null;
    handedOver.current = false; setLaunching(false); setError(''); setStage({ kind: 'idle' });
  };
  const join = async (roomId?: string, createOwn = false) => {
    const request = ++generation.current;
    waitingKey.current = '';
    setError(''); setStage({ kind: 'searching' }); handedOver.current = false;
    const current = () => generation.current === request;
    try {
      let matchId = roomId;
      if (!matchId && !createOwn) matchId = matchingLobbies(await listMatches(server), choice)[0]?.match_id;
      if (!current()) return;
      if (!matchId) {
        const room = await createMatch(server, { name: `${mode.label} · ${format.label}`, mode: choice.mode,
          squad_size: choice.squadSize, team_count: 2, map_id: choice.mapId }, account?.access_token);
        matchId = room.match_id;
      }
      if (!current()) return;
      const client = new NetClient(server, account?.access_token); clientRef.current = client;
      const accept = (snapshot: Snapshot) => {
        if (!current() || handedOver.current) return;
        if (snapshot.game.phase === 'running' || snapshot.game.phase === 'finished') {
          handedOver.current = true; setLaunching(false); onStartRef.current({ client, initial: snapshot });
        } else {
          if (snapshot.game.phase === 'countdown') setLaunching(false);
          // Only membership, phase and displayed seconds affect this screen; positions do not.
          const key = JSON.stringify([snapshot.game.phase, snapshot.game.host_player_id,
            snapshot.game.phase === 'countdown' ? Math.ceil(((snapshot.game.countdown_ends_at_ms ?? 0)-snapshot.server_time_ms)/1000) : null,
            snapshot.game.teams.map(team => [team.team_id,team.player_ids]),
            snapshot.players.map(player => [player.player_id,player.display_name])]);
          if (key !== waitingKey.current) { waitingKey.current = key; setStage({ kind: 'waiting', client, snapshot }); }
        }
      };
      offs.current = [client.onSnapshot(accept), client.onError((code, message) => {
        if (!current()) return;
        setLaunching(false);
        setError(code === 'not_host' ? 'Seul le chef du salon peut lancer la partie.'
          : code === 'not_enough_players' ? 'Il faut des joueurs dans au moins deux équipes.' : message);
      }), client.onClose(reason => {
        if (!current() || handedOver.current) return;
        setError(reason); setLaunching(false); setStage({ kind: 'idle' }); clientRef.current = null;
      })];
      const snapshot = await client.join(matchId, pseudo || 'Joueur', team || undefined);
      if (!current()) { client.leave(); return; }
      accept(snapshot);
    } catch (error) {
      if (!current()) return;
      offs.current.forEach(off => off()); offs.current = [];
      clientRef.current?.close(); clientRef.current = null;
      setError(error instanceof NetError || error instanceof Error ? error.message : 'Impossible de rejoindre le salon.');
      setStage({ kind: 'idle' });
    }
  };
  const launch = () => {
    if (!waiting || !host || !canStart || launching || countdown !== null) return;
    setLaunching(true); setError(''); waiting.client.startMatch();
  };

  return <main className="arena-lobby" style={{ '--mode-accent': mode.accent } as CSSProperties}>
    <header className="arena-lobby__nav">
      <div className="arena-lobby__brand">KC<span>ARENA</span><small>LE SALON</small></div>
      <nav aria-label="Navigation du salon">
        {onAdmin&&<button onClick={onAdmin} disabled={busy}>Administration</button>}
        {onCosmetics && <><button onClick={() => onCosmetics('pass')} disabled={busy}>Passe de combat{economy ? ` · ${unlockedTier(economy.xp)}` : ''}</button><button onClick={() => onCosmetics('locker')} disabled={busy}>Casier</button><button onClick={() => onCosmetics('shop')} disabled={busy}>Boutique</button></>}
        {onAccount && <button onClick={onAccount} disabled={busy}>Mon compte</button>}
        {onSettings && <button onClick={onSettings} disabled={busy}>Paramètres</button>}
        {onLogout && <button onClick={onLogout} disabled={busy || logoutBusy}>{logoutBusy ? 'Déconnexion…' : 'Déconnexion'}</button>}
        {onBack && <button onClick={onBack} disabled={busy}>Retour</button>}
      </nav>
      {onCosmetics && <button className="kc-wallet" disabled={busy} onClick={() => onCosmetics('shop')} aria-label={`Solde : ${economy?.coins ?? '…'} Crédits KC`}><span aria-hidden="true">K</span><b>{economy?.coins ?? '…'}</b></button>}
    </header>
    <div className="arena-lobby__notice" role="alert">{error || message}</div>
    <div className="arena-lobby__layout">
      <section className="arena-lobby__stage" aria-label="Ton équipe">
        <div className="arena-lobby__headline"><span className="arena-lobby__eyebrow">ENSEMBLE DANS L’ARÈNE</span>
          <h1>{mode.label}</h1><p>{arena.label} <span> / </span> {format.label} <span> / </span> Multijoueur</p>
        </div>
        <div className="arena-lobby__player-tag"><b>{pseudo}</b><small>{waiting ? host ? 'CHEF DU SALON' : `ÉQUIPE ${me?.team_id ?? '—'}` : 'PRÊT À JOUER'}</small></div>
        <LobbyPreview skin={skin} cosmeticId={economy?.equipped_skin} />
        <div className="arena-lobby__squad" aria-label={`Équipe de ${choice.squadSize} joueur${choice.squadSize > 1 ? 's' : ''}`}>
          {FORMATS.slice(0, choice.squadSize).map((_, index) => {
            const player = myTeam[index];
            const name = player ? names.get(player.player_id) : !waiting && index === 0 ? pseudo : null;
            return <div className={`arena-lobby__slot${name ? ' arena-lobby__slot--filled' : ''}`} key={index}>
              <span aria-hidden="true">{name ? name.slice(0, 1).toUpperCase() : '+'}</span><small>{name ?? 'Place libre'}</small>
            </div>;
          })}
        </div>
        <p className="arena-lobby__connected">Connecté : {pseudo}</p>
      </section>
      <section className="arena-lobby__config" aria-label="Configuration de la partie">
        <div className="arena-lobby__section-title"><span>01</span><h2>Choisis ton mode</h2></div>
        <div className="arena-lobby__modes" role="group" aria-label="Mode de jeu">
          {MODES.map(item => <button key={item.id} aria-pressed={choice.mode === item.id} disabled={busy}
            className={`arena-mode${choice.mode === item.id ? ' arena-mode--selected' : ''}`}
            onClick={() => setChoice({ ...choice, mode: item.id })}>
            <ModeIcon mode={item.id} /><span><b>{item.label}</b><small>{item.short}</small></span><i aria-hidden="true" />
          </button>)}
        </div>
        <p className="arena-lobby__description">{mode.description}</p>
        <div className="arena-lobby__section-title"><span>02</span><h2>Taille de l’équipe</h2></div>
        <div className="arena-lobby__formats" role="group" aria-label="Taille de l’équipe">
          {FORMATS.map(item => <button key={item.size} aria-label={item.label} aria-pressed={choice.squadSize === item.size} disabled={busy}
            onClick={() => setChoice({ ...choice, squadSize: item.size })}><b>{item.size}</b><span>{item.label}</span></button>)}
        </div>
        <div className="arena-lobby__section-title"><span>03</span><h2>Terrain de jeu</h2></div>
        <div className="arena-lobby__maps" role="group" aria-label="Carte">
          {ARENAS.map(map => <button key={map.id} className={`arena-map arena-map--${map.id}`} aria-pressed={choice.mapId === map.id} disabled={busy}
            style={{ '--map-tone': map.color } as CSSProperties} onClick={() => setChoice({ ...choice, mapId: map.id })}>
            <span className="arena-map__terrain" aria-hidden="true"><i /><i /><i /><i /></span><small>{map.tag}</small><b>{map.label}</b>
          </button>)}
        </div>
        <p className="arena-lobby__description">{arena.description}</p>
        {!waiting && <label className="arena-lobby__placement">Placement dans l’équipe
          <select aria-label="Placement dans l’équipe" value={team} disabled={busy} onChange={event => setTeam(Number(event.target.value))}>
            <option value={0}>Automatique</option><option value={1}>Équipe 1{choice.mode !== 'deathmatch' ? ' · Rouge' : ''}</option>
            <option value={2}>Équipe 2{choice.mode !== 'deathmatch' ? ' · Bleue' : ''}</option>
          </select>
        </label>}
        <div className="arena-lobby__launch">
          {stage.kind === 'idle' && <>
            <p>{roomsLoading ? 'Recherche des salons…' : `${available.length} salon${available.length > 1 ? 's' : ''} disponible${available.length > 1 ? 's' : ''}`}<span>Départ manuel par le chef</span></p>
            <button className="arena-lobby__play" onClick={() => void join()}>{available.length ? 'Rejoindre un salon' : 'Créer un salon'}<span aria-hidden="true">↗</span></button>
            {available.length > 0 && <button className="arena-lobby__secondary" onClick={() => void join(undefined, true)}>Créer mon propre salon</button>}
          </>}
          {stage.kind === 'searching' && <><p role="status">Connexion au salon…</p><button className="arena-lobby__secondary" onClick={cancel}>Annuler</button></>}
          {waiting && <>
            <p role="status">{countdown !== null ? `Départ dans ${countdown} s` : `${roster.length} joueur${roster.length > 1 ? 's' : ''} dans le salon`}<span>{host ? 'Tu es le chef du salon' : 'Le chef choisit quand lancer'}</span></p>
            <button className="arena-lobby__play" onClick={launch} disabled={!host || !canStart || launching || countdown !== null}>
              {countdown !== null ? 'Prépare-toi !' : launching ? 'Lancement…' : host ? 'Lancer la partie' : 'En attente du chef'}
            </button>
            {!canStart && <small>Il faut au moins deux équipes présentes. Les équipes peuvent être incomplètes.</small>}
            <button className="arena-lobby__secondary" onClick={cancel}>Quitter le salon</button>
          </>}
        </div>
      </section>
    </div>
    {waiting ? <section className="arena-lobby__rooms" aria-label="Joueurs du salon"><div className="arena-lobby__section-title"><span>LIVE</span><h2>Dans le salon</h2></div>
      <div className="arena-lobby__roster">{waiting.snapshot.game.teams.filter(group => group.player_ids.length).map(group => <div key={group.team_id}>
        <h3>Équipe {group.team_id} <small>{group.player_ids.length}/{choice.squadSize}</small></h3>
        {group.player_ids.map(id => <p key={id}>{names.get(id) ?? 'Joueur'}{id === waiting.snapshot.game.host_player_id && <small>CHEF</small>}{id === waiting.client.playerId && <small>TOI</small>}</p>)}
      </div>)}</div>
    </section> : <section className="arena-lobby__rooms" aria-label="Salons disponibles"><div className="arena-lobby__section-title"><span>LIVE</span><h2>Rejoins la partie</h2></div>
      {available.length ? <div className="arena-lobby__room-list">{available.map(room => <button key={room.match_id} disabled={busy} onClick={() => void join(room.match_id)}>
        <span><b>{room.name}</b><small>{arena.label} · {format.label}</small></span><span>{room.player_count} joueur{room.player_count > 1 ? 's' : ''} <i aria-hidden="true">↗</i></span>
      </button>)}</div> : <p className="arena-lobby__empty">Le prochain salon peut être le tien. Choisis ton terrain, crée le salon et retrouve les autres joueurs ici.</p>}
    </section>}
    <footer className="arena-lobby__footer"><span>4 TERRAINS · 3 MODES · TON ÉQUIPE</span><span>KC ARENA / MULTIJOUEUR</span></footer>
  </main>;
}
