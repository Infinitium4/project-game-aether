import { DEFAULT_SETTINGS, type Settings } from '../shared/settings';

interface Props {
  settings: Settings;
  onChange(next: Settings): void;
  onBack(): void;
}

export function SettingsScreen({ settings, onChange, onBack }: Props) {
  return (
    <main className="settings">
      <h2 className="settings__title">PARAMÈTRES</h2>

      <label className="field">
        <span className="field__label">Fluidité et qualité</span>
        <select aria-label="Fluidité et qualité" value={settings.graphicsQuality} onChange={event => onChange({ ...settings, graphicsQuality: event.target.value as Settings['graphicsQuality'] })}>
          <option value="auto">Automatique — adapte la résolution</option>
          <option value="performance">Performance — rendu plus léger</option>
          <option value="quality">Qualité — résolution et ombres élevées</option>
        </select>
      </label>

      <fieldset className="field style-picker">
        <legend className="field__label">Rendu</legend>
        <div className="style-picker__options">
          {([['toon', 'Dessin animé'], ['realistic', 'Réaliste']] as const).map(([value, label]) => (
            <label key={value} className={`style-option${settings.renderStyle === value ? ' style-option--on' : ''}`}>
              <input
                type="radio"
                name="renderStyle"
                value={value}
                checked={settings.renderStyle === value}
                onChange={() => onChange({ ...settings, renderStyle: value })}
              />
              {label}
            </label>
          ))}
        </div>
      </fieldset>

      <label className="field">
        <span className="field__label">Sensibilité souris <b>{settings.sensitivity.toFixed(2)}</b></span>
        <input
          type="range" min={0.1} max={5} step={0.05} value={settings.sensitivity}
          onChange={(e) => onChange({ ...settings, sensitivity: Number(e.target.value) })}
        />
      </label>

      <label className="field">
        <span className="field__label">Champ de vision <b>{settings.fov}°</b></span>
        <input
          type="range" min={60} max={110} step={1} value={settings.fov}
          onChange={(e) => onChange({ ...settings, fov: Number(e.target.value) })}
        />
      </label>

      <label className="field field--check">
        <input
          type="checkbox" checked={settings.invertY}
          onChange={(e) => onChange({ ...settings, invertY: e.target.checked })}
        />
        <span className="field__label">Inverser l'axe vertical</span>
      </label>

      <div className="settings__actions">
        <button className="btn" onClick={() => onChange({ ...DEFAULT_SETTINGS })}>Réinitialiser</button>
        <button className="btn btn--primary" onClick={onBack}>Retour</button>
      </div>
    </main>
  );
}
