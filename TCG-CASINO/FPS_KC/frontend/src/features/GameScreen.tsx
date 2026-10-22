import { useEffect, useMemo, useRef, useState } from 'react';
import { Game } from '../game/engine/Game';
import { HudStore } from '../game/ui/hudStore';
import { Hud } from '../game/ui/Hud';
import type { MapDef } from '../game/world/mapTypes';
import type { Settings } from '../shared/settings';

type Phase = 'loading' | 'ready' | 'error';

interface Props {
  settings: Settings;
  map: MapDef;
  onQuit(): void;
}

export function GameScreen({ settings, map, onQuit }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const gameRef = useRef<Game | null>(null);
  const hud = useMemo(() => new HudStore(), []);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const [phase, setPhase] = useState<Phase>('loading');
  const [error, setError] = useState('');
  const [locked, setLocked] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const game = new Game({
      container,
      hud,
      settings: settingsRef.current,
      map,
      onLockChange: setLocked,
    });
    gameRef.current = game;
    game
      .init()
      .then(() => setPhase('ready'))
      .catch((e: unknown) => {
        setError(e instanceof Error ? e.message : String(e));
        setPhase('error');
      });
    return () => {
      game.dispose();
      gameRef.current = null;
    };
  }, [hud, map]);

  // le menu de pause n'apparaît qu'après une première prise de souris : la partie démarre direct
  const [started, setStarted] = useState(false);
  useEffect(() => {
    if (locked) setStarted(true);
  }, [locked]);
  useEffect(() => {
    if (phase === 'ready') gameRef.current?.requestLock();
  }, [phase]);
  const paused = phase === 'ready' && !locked && started;

  return (
    <div className="game">
      <div className="game__canvas" ref={containerRef} onClick={() => gameRef.current?.requestLock()} />
      {phase === 'ready' && <Hud store={hud} />}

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
          <button className="btn btn--primary" onClick={onQuit}>Retour au menu</button>
        </div>
      )}

      {paused && (
        <div className="overlay" onClick={() => gameRef.current?.requestLock()}>
          <h2 className="overlay__title">MENU</h2>
          <p className="overlay__sub">Le jeu continue — cliquez pour reprendre</p>
          <div className="controls">
            <span><kbd>ZQSD</kbd> / <kbd>WASD</kbd> Déplacement</span>
            <span><kbd>Espace</kbd> Saut</span>
            <span><kbd>Maj</kbd> Sprint</span>
            <span><kbd>Clic</kbd> Tir</span>
            <span><kbd>R</kbd> Recharger</span>
          </div>
          <button
            className="btn"
            onClick={(e) => {
              e.stopPropagation();
              onQuit();
            }}
          >
            Quitter vers le menu
          </button>
        </div>
      )}
    </div>
  );
}
