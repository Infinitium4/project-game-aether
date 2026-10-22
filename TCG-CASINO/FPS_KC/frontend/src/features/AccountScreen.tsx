import { useEffect, useState, type FormEvent } from 'react';
import { AccountError, changePassword, loadHistory, loadProfile, loadStats, passwordProblem, signOut, updateProfile, type History, type Profile, type SignedIn, type Stats } from '../shared/accounts';

interface Props { account: SignedIn; onProfile(profile: Profile): void; onSignedOut(message: string): void; onBack(): void }

export function AccountScreen({ account, onProfile, onSignedOut, onBack }: Props) {
  const [name, setName] = useState(account.profile.display_name);
  const [bio, setBio] = useState(account.profile.bio);
  const [color, setColor] = useState(account.profile.avatar_color);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [stats, setStats] = useState<Stats | null>(null);
  const [history, setHistory] = useState<History | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void Promise.all([loadProfile(account), loadStats(account), loadHistory(account)]).then(([profile, stats, history]) => {
      if (active) { setName(profile.display_name); setBio(profile.bio); setColor(profile.avatar_color); setStats(stats); setHistory(history); }
    }).catch((error: unknown) => {
      if (!active) return;
      if (error instanceof AccountError && error.code === 'unauthorized') onSignedOut(error.message);
      else setError(error instanceof Error ? error.message : 'Chargement impossible.');
    });
    return () => { active = false; };
  }, [account.access_token, account.serverUrl]);

  const perform = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true); setError(''); setNotice('');
    try { await work(); } catch (error) {
      if (error instanceof AccountError && error.code === 'unauthorized') onSignedOut(error.message);
      else setError(error instanceof Error ? error.message : 'Opération impossible.');
    } finally { setBusy(false); }
  };
  const save = (event: FormEvent) => {
    event.preventDefault();
    void perform(async () => { onProfile(await updateProfile(account, { display_name: name, bio, avatar_color: color })); setNotice('Profil enregistré.'); });
  };
  const password = (event: FormEvent) => {
    event.preventDefault();
    const problem = passwordProblem(next);
    if (problem) { setError(problem); return; }
    if (next !== confirm) { setError('Les deux mots de passe ne correspondent pas.'); return; }
    void perform(async () => {
      try {
        await changePassword(account, { current_password: current, new_password: next });
        onSignedOut('Mot de passe modifié. Reconnecte-toi avec le nouveau mot de passe.');
      } finally { setCurrent(''); setNext(''); setConfirm(''); }
    });
  };

  return <main className="maps account">
    <h2 className="settings__title">MON COMPTE</h2>
    <p className="login__note">@{account.profile.username} · {account.serverUrl}</p>
    <p className="login__error" role="alert">{error}</p>
    <p className="account__notice" role="status">{notice}</p>
    <div className="account__grid">
      <form className="lobby__box" onSubmit={save} aria-busy={busy}>
        <h3 className="lobby__title">Profil</h3>
        <label className="field"><span className="field__label">Pseudo en jeu</span><input className="login__input" value={name} maxLength={24} disabled={busy} onChange={(e) => setName(e.target.value)} required /></label>
        <label className="field"><span className="field__label">Bio</span><input className="login__input" value={bio} maxLength={160} disabled={busy} onChange={(e) => setBio(e.target.value)} /></label>
        <label className="field"><span className="field__label">Couleur du profil</span><input type="color" value={color} disabled={busy} onChange={(e) => setColor(e.target.value)} /></label>
        <button className="btn btn--primary" disabled={busy} type="submit">Enregistrer le profil</button>
      </form>
      <form className="lobby__box" onSubmit={password} aria-busy={busy}>
        <h3 className="lobby__title">Changer le mot de passe</h3>
        <input type="text" name="username" autoComplete="username" value={account.profile.username} readOnly hidden />
        <label className="field"><span className="field__label">Mot de passe actuel</span><input className="login__input" name="current-password" type="password" autoComplete="current-password" value={current} disabled={busy} onChange={(e) => setCurrent(e.target.value)} required /></label>
        <label className="field"><span className="field__label">Nouveau mot de passe</span><input className="login__input" name="new-password" type="password" autoComplete="new-password" value={next} disabled={busy} onChange={(e) => setNext(e.target.value)} required /></label>
        <label className="field"><span className="field__label">Confirmer le nouveau mot de passe</span><input className="login__input" name="confirm-password" type="password" autoComplete="new-password" value={confirm} disabled={busy} onChange={(e) => setConfirm(e.target.value)} required /></label>
        <p className="login__note">12 caractères minimum. Toutes les sessions seront déconnectées.</p>
        <button className="btn btn--primary" disabled={busy} type="submit">Modifier le mot de passe</button>
      </form>
    </div>
    <section className="lobby__box">
      <h3 className="lobby__title">Résultats multijoueurs</h3>
      {stats && <dl className="account__stats">{[['Parties',stats.matches_played],['Victoires',stats.wins],['Nuls',stats.draws],['Éliminations',stats.kills],['Morts',stats.deaths]].map(([label,value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
      {history?.results.length === 0 && <p className="login__note">Termine une partie multijoueur avec ton compte pour voir tes résultats ici.</p>}
      <ul className="account__results">{history?.results.map((result) => {
        const player = result.participants.find((p) => p.user_id === account.profile.user_id);
        const outcome = result.winner_team_id === null ? 'Match nul' : result.winner_team_id === player?.team_id ? 'Victoire' : 'Défaite';
        return <li key={result.match_id}><strong>{outcome}</strong><span>{result.mode.replaceAll('_',' ')} · {new Date(result.finished_at).toLocaleString('fr-FR')}</span><span>{player?.kills ?? 0} éliminations · {player?.deaths ?? 0} morts</span></li>;
      })}</ul>
      {history?.next_cursor && <button className="btn" disabled={busy} onClick={() => void perform(async () => { const next = await loadHistory(account,history.next_cursor ?? undefined); setHistory({results:[...history.results,...next.results],next_cursor:next.next_cursor}); })}>Résultats précédents</button>}
    </section>
    <div className="settings__actions">
      <button className="btn" disabled={busy} onClick={onBack}>Retour</button>
      <button className="btn" disabled={busy} onClick={() => void perform(async () => { await signOut(account,true); onSignedOut('Toutes les sessions ont été déconnectées.'); })}>Déconnecter toutes les sessions</button>
    </div>
  </main>;
}
