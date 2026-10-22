import { useEffect, useState, type FormEvent } from 'react';
import type { Skin } from '../shared/profile';
import { FaceCapture } from './FaceCapture';
import { defaultServerUrl, saveServerUrl } from '../game/network/NetClient';
import { accountServer, loadCaptcha, passwordProblem, signIn, type Captcha, type SignedIn } from '../shared/accounts';

interface Props {
  message?: string;
  /** `skin` n'est fourni qu'à la création d'un compte */
  onLogin(pseudo: string, skin?: Skin | null, account?: SignedIn): void;
}

/** Connexion et création de compte ; l'accès invité n'existe plus. */
export function LoginScreen({ onLogin, message }: Props) {
  const [pseudo, setPseudo] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [server] = useState(() => import.meta.env.PROD ? location.origin : defaultServerUrl());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [signup, setSignup] = useState(false);
  const [skin, setSkin] = useState<Skin | null>(null);
  const [captcha, setCaptcha] = useState<Captcha | null>(null);
  const [captchaAnswer, setCaptchaAnswer] = useState('');

  let secure = false;
  try { accountServer(server); secure = true; } catch { /* accounts unavailable on this address */ }

  const refreshCaptcha = async () => {
    setCaptcha(null); setCaptchaAnswer('');
    try { setCaptcha(await loadCaptcha(server)); }
    catch (error) { setError(error instanceof Error ? error.message : 'Code de vérification indisponible.'); }
  };
  useEffect(() => {
    if (signup && secure) void refreshCaptcha();
  }, [signup, secure, server]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!/^[a-zA-Z0-9_]{3,24}$/.test(pseudo)) return setError('Identifiant : 3 à 24 lettres, chiffres ou tirets bas.');
    if (password.length === 0) return setError('Saisis un mot de passe.');
    if (signup) {
      const problem = passwordProblem(password);
      if (problem) return setError(problem);
      if (password !== confirm) return setError('Les deux mots de passe ne correspondent pas.');
      if (!captcha || captchaAnswer.trim().length === 0) return setError('Recopie le code de vérification.');
    }
    setBusy(true); setError('');
    try {
      const account = await signIn(server, signup && captcha
        ? { username: pseudo, password, captcha_id: captcha.captcha_id, captcha_answer: captchaAnswer.trim() }
        : { username: pseudo, password }, signup);
      setPassword(''); setConfirm(''); saveServerUrl(account.serverUrl);
      onLogin(account.profile.display_name, signup ? skin : undefined, account);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Connexion impossible.');
      if (signup) void refreshCaptcha(); // un code n'est valable qu'une seule fois
    }
    finally { setPassword(''); setConfirm(''); setBusy(false); }
  };

  return (
    <main className="menu menu--auth">
      <div className="menu__backdrop" aria-hidden="true" />
      <div className="menu__grain" aria-hidden="true" />

      <header className="menu__brand">
        <span className="menu__eyebrow">Simulation tactique · Prototype</span>
        <h1 className="menu__title">KC ARENA</h1>
        <p className="menu__tagline">Précision. Couverture. Sang-froid.</p>
      </header>

      <form className="login" onSubmit={(event) => void submit(event)} noValidate aria-busy={busy}>
        <h2 className="login__title">{signup ? 'Créer un compte' : 'Connexion'}</h2>
        {message && <p className="account__notice" role="status">{message}</p>}
        {!secure && <p className="login__note">Les comptes ne sont pas disponibles sur cette adresse. Ouvre le site du jeu.</p>}
        <label className="field">
          <span className="field__label">Identifiant</span>
          <input
            className="login__input" name="username" autoFocus autoComplete="username" maxLength={24} disabled={busy} spellCheck={false}
            value={pseudo} onChange={(e) => { setPseudo(e.target.value); setError(''); }}
          />
        </label>
        <label className="field">
          <span className="field__label">Mot de passe</span>
          <input
            className="login__input" name="password" type="password" autoComplete={signup ? 'new-password' : 'current-password'} disabled={busy || !secure} aria-describedby={signup ? 'password-help' : undefined}
            value={password} onChange={(e) => { setPassword(e.target.value); setError(''); }}
          />
        </label>
        {signup && <>
          <p id="password-help" className="login__note">12 caractères minimum, 128 octets maximum. Les espaces sont conservés.</p>
          <label className="field"><span className="field__label">Confirmer le mot de passe</span>
            <input className="login__input" name="confirm-password" type="password" autoComplete="new-password" disabled={busy || !secure} value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          </label>
        </>}
        {signup && <FaceCapture value={skin} onChange={setSkin} />}
        {signup && <div className="captcha">
          {captcha
            ? <img className="captcha__image" width={200} height={70} alt="Code de vérification à recopier" src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(captcha.svg)}`} />
            : <div className="captcha__image captcha__image--loading" aria-hidden="true" />}
          <label className="field"><span className="field__label">Code de vérification</span>
            <input className="login__input" name="captcha" inputMode="numeric" autoComplete="off" maxLength={5} disabled={busy || !secure} spellCheck={false}
              value={captchaAnswer} onChange={(e) => { setCaptchaAnswer(e.target.value); setError(''); }} />
          </label>
          <button className="btn" type="button" disabled={busy || !secure} onClick={() => void refreshCaptcha()}>Nouveau code</button>
        </div>}
        <p className="login__error" role="alert">{error}</p>
        <button className="btn btn--primary" type="submit" disabled={busy || !secure}>{busy ? 'Connexion…' : signup ? 'Créer mon compte' : 'Se connecter'}</button>
        <button className="btn" type="button" disabled={busy} onClick={() => { setSignup(!signup); setError(''); setPassword(''); setConfirm(''); }}>
          {signup ? "J'ai déjà un compte" : 'Créer un compte'}
        </button>
        <p className="login__note">Le compte est sauvegardé sur le serveur. Tu restes connecté en actualisant cet onglet. Le skin reste dans ce navigateur.</p>
      </form>

      <footer className="menu__foot">
        <span>Assets temporaires — textures procédurales</span>
        <span>v0.1</span>
      </footer>
    </main>
  );
}
