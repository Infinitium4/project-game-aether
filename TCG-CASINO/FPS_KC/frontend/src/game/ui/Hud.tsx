import { useEffect, useState } from 'react';
import { useHud, type HudStore } from './hudStore';

const HIT_MARKER_MS = 140;
const HURT_MS = 350;
const PICKUP_MS = 2200;
const MAX_DRINK_SLOTS = 3;
const DRINK_KEY_LABELS = ['3', '4', '5'] as const;

export function Hud({ store }: { store: HudStore }) {
  const hud = useHud(store);
  const [hitVisible, setHitVisible] = useState(false);
  const [hurt, setHurt] = useState(false);
  const [pickupVisible, setPickupVisible] = useState(false);

  useEffect(() => {
    if (!hud.lastHitAt) return;
    setHitVisible(true);
    const id = window.setTimeout(() => setHitVisible(false), HIT_MARKER_MS);
    return () => window.clearTimeout(id);
  }, [hud.lastHitAt]);

  useEffect(() => {
    if (!hud.damageAt) return;
    setHurt(true);
    const id = window.setTimeout(() => setHurt(false), HURT_MS);
    return () => window.clearTimeout(id);
  }, [hud.damageAt]);

  useEffect(() => {
    if (!hud.pickupAt) return;
    setPickupVisible(true);
    const id = window.setTimeout(() => setPickupVisible(false), PICKUP_MS);
    return () => window.clearTimeout(id);
  }, [hud.pickupAt]);

  return (
    <div className="hud" aria-hidden="true">
      {hurt && <div className="hud__hurt" />}
      {hud.dead && <div className="hud__dead">ÉLIMINÉ</div>}
      {hud.scoped && <Scope zoom={hud.scopeZoom} />}
      {!hud.inVehicle && !hud.scoped && <div className={`crosshair${hitVisible ? ' crosshair--hit' : ''}`}>
        <i /><i /><i /><i />
      </div>}

      {hud.prompt && <div className="hud__prompt">{hud.prompt}</div>}
      {hud.drinking && <div className="hud__prompt">TU BOIS…</div>}

      {hud.mode === 'local-training' && <div className="hotbar">
        {hud.loadout.map((id, i) => (
          <div key={id} className={`slot${hud.activeWeapon === id ? ' slot--on' : ''}`}>
            <span className="slot__key">{i + 1}</span>
            {hud.weaponIcons[id] && <img className="slot__icon" src={hud.weaponIcons[id]} alt="" />}
            <span className="slot__ammo">{id === 'knife' ? '∞' : (hud.weaponAmmo[id] ?? '')}</span>
          </div>
        ))}
        <span className="hotbar__sep" />
        {Array.from({ length: MAX_DRINK_SLOTS }, (_, i) => {
          const name = hud.drinks[i];
          return (
            <div key={i} className={`slot slot--item${name ? '' : ' slot--empty'}`}>
              <span className="slot__key">{DRINK_KEY_LABELS[i]}</span>
              {name && hud.drinkIcons[name] && <img className="slot__icon slot__icon--can" src={hud.drinkIcons[name]} alt="" />}
            </div>
          );
        })}
      </div>}
      {pickupVisible && <div className="hud__pickup">{hud.pickupText}</div>}

      <div className="hud__top">
        <span className="tag">{hud.mode === 'multiplayer' ? 'MULTIJOUEUR' : 'ENTRAÎNEMENT LOCAL'}</span>
        {hud.mode === 'local-training' && <span className="hud__score">CIBLES <b>{hud.targetsDestroyed}</b></span>}
        {hud.botsTotal > 0 && (
          <span className="hud__score">
            ÉLIMINATIONS <b>{hud.kills}</b> · MORTS <b>{hud.deaths}</b> · ENNEMIS <b>{hud.botsAlive}/{hud.botsTotal}</b>
          </span>
        )}
        <span className="hud__fps">{hud.fps} FPS · {hud.backend}</span>
      </div>

      <div className="hud__bottom-left">
        <Bar label="BOUCLIER" value={hud.shield} className="bar--shield" />
        <Bar label="SANTÉ" value={hud.health} className="bar--health" />
        {hud.mode === 'local-training' && hud.botsTotal === 0 && <small className="hud__note">valeurs non simulées en mode local</small>}
      </div>

      {hud.vehiclePrompt && !hud.inVehicle && !hud.dead && (
        <div className="hud__vehicle-prompt">
          <kbd>F</kbd> MONTER · {hud.vehiclePrompt}
        </div>
      )}

      {hud.inVehicle ? (
        <div className="hud__bottom-right hud__drive">
          <div className="ammo">
            <span className="ammo__count">{hud.speedKmh}</span>
            <span className="ammo__mag">km/h</span>
          </div>
          <Bar label={hud.vehicleName} value={hud.vehicleHp} className="bar--vehicle" />
          <span className="hud__keys">ZQSD · CONDUIRE · ESPACE · FREIN À MAIN</span>
          <span className="hud__keys">F · DESCENDRE</span>
        </div>
      ) : (
      <div className="hud__bottom-right">
        {hud.magSize > 0 && (
          <div className={`ammo${hud.reloading ? ' ammo--reload' : ''}${hud.ammo <= 5 ? ' ammo--low' : ''}`}>
            <span className="ammo__count">{hud.reloading ? '--' : hud.ammo}</span>
            <span className="ammo__mag">/ {hud.magSize}</span>
          </div>
        )}
        <span className="hud__keys" style={hud.weaponColor ? { color: hud.weaponColor } : undefined}>
          {hud.weaponName}{hud.mode === 'local-training' ? ' · 1-2 / molette · CLIC DROIT : VISER' : ''}
        </span>
        {hud.magSize > 0 && <span className="hud__keys">{hud.reloading ? 'RECHARGEMENT…' : 'R · RECHARGER'}</span>}
        {hud.magSize === 0 && hud.mode === 'multiplayer' && <span className="hud__keys">OUVRE UN COFFRE POUR T'ARMER</span>}
      </div>
      )}
    </div>
  );
}

/** Lunette de sniper : vignette noire en cercle, réticule à graduations et indication du grossissement. */
function Scope({ zoom }: { zoom: number }) {
  const ticks = [-80, -60, -40, -20, 20, 40, 60, 80];
  return (
    <div className="scope">
      <svg className="scope__reticle" viewBox="-100 -100 200 200">
        <line x1="-100" y1="0" x2="-8" y2="0" />
        <line x1="8" y1="0" x2="100" y2="0" />
        <line x1="0" y1="8" x2="0" y2="100" />
        <line x1="0" y1="-100" x2="0" y2="-8" />
        <line className="scope__thick" x1="-100" y1="0" x2="-45" y2="0" />
        <line className="scope__thick" x1="45" y1="0" x2="100" y2="0" />
        <line className="scope__thick" x1="0" y1="45" x2="0" y2="100" />
        {ticks.map((t) => (
          <g key={t}>
            <line x1={t} y1="-2.5" x2={t} y2="2.5" />
            <line x1="-2.5" y1={t} x2="2.5" y2={t} />
          </g>
        ))}
        <circle className="scope__dot" cx="0" cy="0" r="0.7" />
      </svg>
      <span className="scope__zoom">×{zoom}</span>
    </div>
  );
}

function Bar({ label, value, className }: { label: string; value: number; className: string }) {
  return (
    <div className={`bar ${className}`}>
      <span className="bar__label">{label}</span>
      <div className="bar__track"><div className="bar__fill" style={{ width: `${value}%` }} /></div>
      <span className="bar__value">{value}</span>
    </div>
  );
}
