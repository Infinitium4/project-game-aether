import { useEffect, useMemo, useRef, useState } from 'react';
import { NetGame } from '../game/net/NetGame';
import { NetHud } from '../game/net/NetHud';
import { NetStore, useNet } from '../game/net/netStore';
import { Matchmaking, type Session, type LobbyActions } from './Matchmaking';
import { Hud } from '../game/ui/Hud';
import { HudStore } from '../game/ui/hudStore';
import type { Settings } from '../shared/settings';
import type { SignedIn } from '../shared/accounts';
import { PracticeTools } from './PracticeTools';

interface Props extends LobbyActions {
  settings: Settings;
  pseudo: string;
  account?: SignedIn | null;
  onQuit?(): void;
}

/** Shared lobby with mode/map/team selection, then the authoritative multiplayer match. */
export function MultiplayerScreen({ settings, pseudo, account, onQuit, ...actions }: Props) {
  const [session, setSession] = useState<Session | null>(null);
  useEffect(() => () => { session?.client.close(); }, [session]);
  if (session) {
    return (
      <NetGameScreen
        settings={settings}
        session={session}
        onQuit={() => {
          session.client.leave();
          setSession(null);
        }}
      />
    );
  }
  return <Matchmaking {...actions} pseudo={pseudo} account={account} onStart={setSession} onBack={onQuit} />;
}

type Phase = 'loading' | 'ready' | 'error';

export function NetGameScreen({ settings, session, account, onQuit }: { settings: Settings; session: Session; account?:SignedIn; onQuit(): void }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const gameRef = useRef<NetGame | null>(null);
  const hud = useMemo(() => new HudStore(), []);
  const net = useMemo(() => new NetStore(), []);
  const netState = useNet(net);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const [phase, setPhase] = useState<Phase>('loading');
  const [error, setError] = useState('');
  const [locked, setLocked] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const game = new NetGame({
      container,
      hud,
      net,
      client: session.client,
      initial: session.initial,
      settings: settingsRef.current,
      onLockChange: setLocked,
    });
    gameRef.current = game;
    const offClose = session.client.onClose((reason) => net.patch({ disconnected: reason }));
    game
      .init()
      .then(() => setPhase('ready'))
      .catch((e: unknown) => {
        setError(e instanceof Error ? e.message : String(e));
        setPhase('error');
      });
    return () => {
      offClose();
      game.dispose();
      gameRef.current = null;
    };
  }, [hud, net, session]);

  // le menu de pause n'apparaît qu'après une première prise de souris : la partie démarre direct
  const [started, setStarted] = useState(false);
  useEffect(() => {
    if (locked) setStarted(true);
  }, [locked]);
  useEffect(() => {
    if (phase === 'ready') gameRef.current?.requestLock();
  }, [phase]);
  const paused = phase === 'ready' && !locked && started && netState.phase !== 'finished' && !netState.disconnected;

  return (
    <div className="game">
      <div className="game__canvas" ref={containerRef} onClick={() => gameRef.current?.requestLock()} />
      {phase === 'ready' && <Hud store={hud} />}
      {phase === 'ready' && <NetHud store={net} onLeave={onQuit} />}

      {phase === 'loading' && (
        <div className="overlay">
          <div className="loader" />
          <p className="overlay__sub">Initialisation du rendu…</p>
        </div>
      )}

      {phase === 'error' && (
        <div className="overlay">
          <h2 className="overlay__title">Échec du rendu</h2>
          <p className="overlay__sub">{error || 'Impossible de démarrer la scène 3D.'}</p>
          <button className="btn btn--primary" onClick={onQuit}>Quitter la partie</button>
        </div>
      )}

      {paused && (
        <div className="overlay" onClick={() => gameRef.current?.requestLock()}>
          <h2 className="overlay__title">PAUSE</h2>
          <p className="overlay__sub">La partie continue sur le serveur. Cliquez pour reprendre.</p>
          <div className="controls">
            <span><kbd>ZQSD</kbd> / <kbd>WASD</kbd> Déplacement</span>
            <span><kbd>Espace</kbd> Saut</span>
            <span><kbd>Clic</kbd> Tir</span>
            <span><kbd>R</kbd> Recharger</span>
            <span><kbd>Tab</kbd> Tableau des scores</span>
          </div>
          <button
            className="btn"
            onClick={(e) => {
              e.stopPropagation();
              onQuit();
            }}
          >
            Quitter la partie
          </button>
        </div>
      )}
      {session.initial.game.practice && account?.profile.is_admin && phase==='ready' && !netState.disconnected && <PracticeTools account={account} matchId={session.initial.match_id} locked={locked} onResume={()=>gameRef.current?.requestLock()} onLeave={onQuit}/>}
    </div>
  );
}
