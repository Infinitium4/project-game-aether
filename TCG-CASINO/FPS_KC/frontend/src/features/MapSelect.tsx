import { MAP_LIST } from '../game/world/maps';
import type { MapId } from '../game/world/mapTypes';

interface Props {
  selected: MapId;
  onPick(id: MapId): void;
  onBack(): void;
}

export function MapSelect({ selected, onPick, onBack }: Props) {
  return (
    <main className="maps">
      <h2 className="settings__title">CHOIX DE LA CARTE</h2>
      <div className="maps__list">
        {MAP_LIST.map((m) => (
          <button
            key={m.id}
            className={`map-card${m.id === selected ? ' map-card--last' : ''}`}
            onClick={() => onPick(m.id)}
          >
            <span className="map-card__name">{m.name}</span>
            <span className="map-card__desc">{m.description}</span>
            <span className="map-card__cta">Jouer</span>
          </button>
        ))}
      </div>
      <div className="settings__actions">
        <button className="btn" onClick={onBack}>Retour</button>
      </div>
    </main>
  );
}
