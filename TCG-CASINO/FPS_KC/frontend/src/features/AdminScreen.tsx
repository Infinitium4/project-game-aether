import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AccountError, adminAccounts, adminDeleteAccount, adminOverview, adminRevokeSessions, adminSignIn, adminSignOut,
  type AdminAccount, type AdminOverview, type AdminSignedIn,
} from '../shared/accounts';

interface Props { server: string; onBack(): void }

/** Inactivité tolérée côté navigateur avant déconnexion (le serveur coupe aussi à 15 min). */
const IDLE_MS = 10 * 60_000;

/**
 * Tableau de bord réservé à l'équipe (page /admin). Identifiant + mot de passe individuels vérifiés côté
 * serveur (ADMIN_ACCOUNTS), page accessible seulement par le tunnel SSH. Le jeton reste en mémoire.
 */
export function AdminScreen({ server, onBack }: Props) {
  const [admin, setAdmin] = useState<AdminSignedIn | null>(null);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [accounts, setAccounts] = useState<AdminAccount[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const expired = (error: unknown) => {
    if (error instanceof AccountError && error.code === 'admin_denied') { setAdmin(null); setError(error.message); return true; }
    return false;
  };
  const refresh = useCallback(async (current: AdminSignedIn) => {
    try {
      const [stats, list] = await Promise.all([adminOverview(current), adminAccounts(current)]);
      setOverview(stats); setAccounts(list.accounts);
    } catch (error) { if (!expired(error)) setError(error instanceof Error ? error.message : 'Chargement impossible.'); }
  }, []);

  // déconnexion automatique après une période sans action
  useEffect(() => {
    if (!admin) return;
    let timer = window.setTimeout(() => { setAdmin(null); setError('Session fermée pour inactivité.'); void adminSignOut(admin).catch(() => undefined); }, IDLE_MS);
    const reset = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => { setAdmin(null); setError('Session fermée pour inactivité.'); void adminSignOut(admin).catch(() => undefined); }, IDLE_MS);
    };
    const events = ['pointerdown', 'keydown'] as const;
    for (const name of events) window.addEventListener(name, reset);
    return () => { window.clearTimeout(timer); for (const name of events) window.removeEventListener(name, reset); };
  }, [admin]);

  useEffect(() => {
    if (!admin) return;
    void refresh(admin);
    const id = window.setInterval(() => void refresh(admin), 15_000);
    return () => window.clearInterval(id);
  }, [admin, refresh]);

  const login = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || username.trim().length === 0 || password.length === 0) return;
    setBusy(true); setError('');
    try { setAdmin(await adminSignIn(server, username.trim(), password)); }
    catch (error) {
      setError(error instanceof AccountError && error.code === 'rate_limited'
        ? 'Trop d’échecs. Patiente quelques minutes avant de réessayer.'
        : error instanceof Error ? error.message : 'Connexion impossible.');
    }
    finally { setPassword(''); setBusy(false); }
  };
  const leave = async () => {
    if (admin) await adminSignOut(admin).catch(() => undefined);
    setAdmin(null); onBack();
  };
  const act = async (work: () => Promise<void>) => {
    if (busy || !admin) return;
    setBusy(true); setError('');
    try { await work(); await refresh(admin); }
    catch (error) { if (!expired(error)) setError(error instanceof Error ? error.message : 'Opération impossible.'); }
    finally { setBusy(false); }
  };

  if (!admin) {
    return (
      <main className="menu menu--auth">
        <div className="menu__backdrop" aria-hidden="true" />
        <div className="menu__grain" aria-hidden="true" />
        <header className="menu__brand">
          <span className="menu__eyebrow">Espace réservé</span>
          <h1 className="menu__title">ADMIN</h1>
        </header>
        <form className="login" onSubmit={(event) => void login(event)} noValidate aria-busy={busy}>
          <h2 className="login__title">Administration</h2>
          <label className="field"><span className="field__label">Identifiant administrateur</span>
            <input className="login__input" name="admin-username" type="text" autoComplete="username" autoFocus spellCheck={false} disabled={busy}
              value={username} onChange={(e) => { setUsername(e.target.value); setError(''); }} />
          </label>
          <label className="field"><span className="field__label">Mot de passe administrateur</span>
            <input className="login__input" name="admin-password" type="password" autoComplete="current-password" disabled={busy}
              value={password} onChange={(e) => { setPassword(e.target.value); setError(''); }} />
          </label>
          <p className="login__error" role="alert">{error}</p>
          <button className="btn btn--primary" type="submit" disabled={busy}>{busy ? 'Connexion…' : 'Entrer'}</button>
          <button className="btn" type="button" disabled={busy} onClick={onBack}>Retour</button>
        </form>
      </main>
    );
  }

  const tiles: [string, number | undefined][] = [
    ['Comptes', overview?.accounts], ['Nouveaux (24 h)', overview?.new_accounts_24h], ['Sessions actives', overview?.active_sessions],
    ['Parties jouées', overview?.matches_played], ['Parties en cours', overview?.live_matches],
  ];
  return <main className="maps admin">
    <h2 className="settings__title">ADMINISTRATION</h2>
    <p className="login__note">{admin.serverUrl} · session de 1 h au plus, fermée après 10 min d’inactivité</p>
    <p className="login__error" role="alert">{error}</p>
    <dl className="admin__tiles">
      {tiles.map(([label, value]) => <div className="admin__tile" key={label}><dt>{label}</dt><dd>{value ?? '–'}</dd></div>)}
    </dl>
    <section className="lobby__box">
      <h3 className="lobby__title">Comptes ({accounts.length})</h3>
      <div className="admin__scroll">
        <table className="admin__table">
          <thead><tr><th>Identifiant</th><th>Pseudo</th><th>Créé le</th><th>Sessions</th><th>Parties</th><th /></tr></thead>
          <tbody>
            {accounts.map((account) => <tr key={account.user_id}>
              <td>@{account.username}</td>
              <td>{account.display_name}</td>
              <td>{new Date(account.created_at).toLocaleString('fr-FR')}</td>
              <td>{account.active_sessions}</td>
              <td>{account.matches}</td>
              <td className="admin__actions">
                <button className="btn" type="button" disabled={busy || account.active_sessions === 0}
                  onClick={() => void act(() => adminRevokeSessions(admin, account.user_id))}>Déconnecter</button>
                <button className="btn" type="button" disabled={busy}
                  onClick={() => { if (window.confirm(`Supprimer définitivement @${account.username} ?`)) void act(() => adminDeleteAccount(admin, account.user_id)); }}>Supprimer</button>
              </td>
            </tr>)}
          </tbody>
        </table>
      </div>
    </section>
    <div className="admin__actions">
      <button className="btn" type="button" disabled={busy} onClick={() => void act(async () => undefined)}>Actualiser</button>
      <button className="btn" type="button" onClick={() => void leave()}>Quitter l'admin</button>
    </div>
  </main>;
}
