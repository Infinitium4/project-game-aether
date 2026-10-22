import { useMemo } from 'react';
import { renderAvatar } from '../game/player/SkinHead';
import type { Skin } from '../shared/profile';

interface Props {
  pseudo: string;
  skin: Skin | null;
  message?: string;
  logoutBusy?: boolean;
  onAccount?(): void;
  onLogout(): void;
  onPlay(): void;
  onMultiplayer(): void;
  onSettings(): void;
}

export function MainMenu({ pseudo, skin, message, logoutBusy, onAccount, onLogout, onPlay, onMultiplayer, onSettings }: Props) {
  const avatar = useMemo(() => (skin ? renderAvatar(skin, 'toon') : null), [skin]);
  return (
    <main className="menu">
      <div className="menu__backdrop" aria-hidden="true" />
      <div className="menu__grain" aria-hidden="true" />

      <header className="menu__brand">
        <span className="menu__eyebrow">Simulation tactique · Prototype</span>
        <h1 className="menu__title">KC ARENA</h1>
        <p className="menu__tagline">Précision. Couverture. Sang-froid.</p>
      </header>

      <nav className="menu__nav" aria-label="Menu principal">
        {onAccount && <button className="nav-btn" onClick={onAccount}><span className="nav-btn__label">Mon compte</span><span className="nav-btn__hint">Profil · résultats · mot de passe</span></button>}
        <button className="nav-btn nav-btn--primary" onClick={onPlay}>
          <span className="nav-btn__label">Entraînement</span>
          <span className="nav-btn__hint">Dépôt de conteneurs · cibles</span>
        </button>
        <button className="nav-btn" onClick={onMultiplayer}>
          <span className="nav-btn__label">Battle royale</span>
          <span className="nav-btn__hint">Matchmaking · solo, duo ou trio · coffres et armes</span>
        </button>
        <button className="nav-btn" onClick={onSettings}>
          <span className="nav-btn__label">Paramètres</span>
          <span className="nav-btn__hint">Souris · champ de vision</span>
        </button>
      </nav>

      <footer className="menu__foot">
        <span>
          {avatar && <img className="menu__avatar" src={avatar} alt="" />}
          Connecté : {pseudo} ·{' '}
          <button className="menu__logout" disabled={logoutBusy} onClick={onLogout}>{logoutBusy ? 'Déconnexion…' : 'Déconnexion'}</button>
          {message && <span className="login__error" role="alert"> {message}</span>}
        </span>
        <span>v0.1</span>
      </footer>
    </main>
  );
}
