import { useEffect } from 'react';
import { useNet, MODE_LABEL, type NetStore } from './netStore';

const mmss = (s: number): string => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** Bandeau de partie (mode, scores, minuteur), messages d'attente / départ, tableau et résultat. */
export function NetHud({ store, onLeave }: { store: NetStore; onLeave(): void }) {
  const net = useNet(store);
  const finished = net.phase === 'finished';
  const showTable = net.showScores || finished;
  useEffect(() => {
    if ((finished || net.disconnected) && document.pointerLockElement) document.exitPointerLock();
  }, [finished, net.disconnected]);

  return (
    <div className="nethud">
      <div className="nethud__bar">
        <span className="tag">{MODE_LABEL[net.mode]}</span>
        <span className="nethud__teams">
          {net.teams.map((t) => (
            <span key={t.id} className={`nethud__team${t.id === net.myTeam ? ' nethud__team--me' : ''}`} style={{ borderColor: t.css }}>
              <i style={{ background: t.css }} />
              {net.mode === 'battle_royale' ? `${t.alive}/${t.size}` : t.score}
            </span>
          ))}
          {net.scoreLimit !== null && <small>objectif {net.scoreLimit}</small>}
        </span>
        {net.remainingS !== null && <span className="nethud__time">{mmss(net.remainingS)}</span>}
        {net.zoneRadius !== null && <span className="nethud__zone">ZONE {net.zoneRadius} m</span>}
        <span className="nethud__ping">{net.pingMs ? `${net.pingMs} ms` : ''}</span>
      </div>

      {net.phase === 'waiting' && (
        <div className="nethud__msg">
          EN ATTENTE DES JOUEURS <b>{net.playerCount}</b>
          <small>Le chef du salon choisit quand lancer la partie.</small>
        </div>
      )}
      {net.phase === 'countdown' && net.countdownS !== null && (
        <div className="nethud__msg nethud__msg--big">
          DÉPART DANS <b>{net.countdownS}</b>
        </div>
      )}
      {net.respawnS !== null && net.phase === 'running' && (
        <div className="nethud__msg">
          {net.mode === 'battle_royale' ? 'ÉLIMINÉ' : <>RÉAPPARITION DANS <b>{net.respawnS}</b></>}
        </div>
      )}

      {showTable && (
        <div className="nethud__table" role="table">
          {finished && (
            <div className={`nethud__result${net.resultWin === true ? ' nethud__result--win' : ''}`}>{net.resultText}</div>
          )}
          <div className="nethud__row nethud__row--head">
            <span>Joueur</span><span>É</span><span>M</span>
          </div>
          {net.rows.map((r, i) => (
            <div key={i} className={`nethud__row${r.me ? ' nethud__row--me' : ''}${r.connected ? '' : ' nethud__row--off'}`}>
              <span><i style={{ background: r.css }} />{r.name}{r.alive ? '' : ' ✝'}</span>
              <span>{r.kills}</span>
              <span>{r.deaths}</span>
            </div>
          ))}
          {finished && <button className="btn btn--primary" onClick={onLeave}>Quitter la partie</button>}
        </div>
      )}

      {net.disconnected && (
        <div className="overlay">
          <h2 className="overlay__title">DÉCONNECTÉ</h2>
          <p className="overlay__sub">{net.disconnected}</p>
          <button className="btn btn--primary" onClick={onLeave}>Retour</button>
        </div>
      )}
    </div>
  );
}
