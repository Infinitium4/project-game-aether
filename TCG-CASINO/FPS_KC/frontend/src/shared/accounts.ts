import type { AdminAccount, AdminOverview, AdminSession, Captcha, ChangePassword, History, Login, Profile, ProfilePatch, Register, Session, Stats, WebSocketTicket } from '../../../contracts/accounts';

export type { Profile, Stats, History, Captcha, AdminAccount, AdminOverview };
export interface SignedIn extends Session { serverUrl: string }

const messages: Record<string, string> = {
  admin_required: 'Cet accès est réservé aux administrateurs.',
  admin_self_lockout: 'Tu ne peux pas retirer ton propre accès administrateur.',
  last_admin: 'Il faut conserver au moins un administrateur actif.',
  insufficient_funds: 'Tu n’as pas assez de crédits pour cette tenue.',
  tier_locked: 'Gagne encore de l’XP pour débloquer ce palier.',
  skin_not_owned: 'Débloque cette tenue avant de l’équiper.',
  invalid_credentials: 'Identifiant ou mot de passe incorrect.',
  username_taken: 'Cet identifiant est déjà utilisé.',
  unauthorized: 'La session a expiré. Reconnecte-toi.',
  rate_limited: 'Trop de tentatives. Réessaie dans une minute.',
  auth_busy: 'Le serveur est occupé. Réessaie dans quelques instants.',
  auth_unavailable: 'Les comptes ne sont pas encore disponibles sur ce serveur.',
  database_unavailable: 'La sauvegarde est temporairement indisponible.',
  https_required: 'Les comptes ne sont pas disponibles sur cette adresse. Ouvre le site du jeu.',
  invalid_request: 'Vérifie les champs et les limites indiquées.',
  captcha_invalid: 'Code de vérification incorrect. Un nouveau code a été généré.',
  admin_denied: 'Mot de passe administrateur incorrect ou session admin expirée.',
  admin_unavailable: 'Le tableau de bord admin n’est pas activé sur ce serveur.',
  invalid_name: 'Le pseudo doit contenir 1 à 24 caractères, sans espaces au début ou à la fin.',
};
export class AccountError extends Error {
  constructor(readonly code: string, fallback = 'Le serveur ne répond pas. Réessaie.') {
    super(messages[code] ?? fallback);
  }
}

export function accountServer(base: string): string {
  let url: URL;
  try { url = new URL(base.trim()); } catch { throw new AccountError('invalid_server', 'Adresse du serveur invalide.'); }
  if (url.username || url.password || url.search || url.hash || (url.pathname !== '/' && url.pathname !== '')) {
    throw new AccountError('invalid_server', 'Utilise une adresse de serveur sans chemin ni identifiants.');
  }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) {
    throw new AccountError('https_required');
  }
  return url.origin;
}

/** Browser sessions use HttpOnly cookies; legacy/native bearer tokens stay out of URLs. */
export async function accountRequest<T>(base: string, path: string, token?: string, method = 'GET', data?: unknown): Promise<T> {
  const server = accountServer(base);
  const headers: Record<string, string> = { 'X-FPS-Browser-Session': '1' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (data !== undefined) headers['Content-Type'] = 'application/json';
  let response: Response;
  try {
    response = await fetch(`${server}${path}`, {
      method, headers, ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
      cache: 'no-store', credentials: 'include', redirect: 'error', signal: AbortSignal.timeout(10_000),
    });
  } catch { throw new AccountError('unreachable'); }
  if (response.status === 204) return undefined as T;
  const body = await response.json().catch(() => null) as { error?: { code?: string } } | null;
  if (!response.ok) throw new AccountError(body?.error?.code ?? `http_${response.status}`);
  return body as T;
}

export async function signIn(base: string, data: Login | Register, signup: boolean): Promise<SignedIn> {
  const serverUrl = accountServer(base);
  const session = await accountRequest<Session>(serverUrl, `/api/v2/auth/${signup ? 'register' : 'login'}`, undefined, 'POST', data);
  return { ...session, serverUrl };
}
export const loadCaptcha = (base: string): Promise<Captcha> => accountRequest(base, '/api/v2/auth/captcha');

export interface AdminSignedIn extends AdminSession { serverUrl: string }
export async function adminSignIn(base: string, username: string, password: string): Promise<AdminSignedIn> {
  const serverUrl = accountServer(base);
  return { ...await accountRequest<AdminSession>(serverUrl, '/api/v2/admin/login', undefined, 'POST', { username, password }), serverUrl };
}
export const adminSignOut = (admin: AdminSignedIn): Promise<void> => accountRequest(admin.serverUrl, '/api/v2/admin/logout', admin.access_token, 'POST');
export const adminOverview = (admin: AdminSignedIn): Promise<AdminOverview> => accountRequest(admin.serverUrl, '/api/v2/admin/overview', admin.access_token);
export const adminAccounts = (admin: AdminSignedIn): Promise<{ accounts: AdminAccount[] }> => accountRequest(admin.serverUrl, '/api/v2/admin/accounts', admin.access_token);
export const adminRevokeSessions = (admin: AdminSignedIn, id: string): Promise<void> => accountRequest(admin.serverUrl, `/api/v2/admin/accounts/${id}/sessions`, admin.access_token, 'DELETE');
export const adminDeleteAccount = (admin: AdminSignedIn, id: string): Promise<void> => accountRequest(admin.serverUrl, `/api/v2/admin/accounts/${id}`, admin.access_token, 'DELETE');

export const signOut = (account: SignedIn, all = false): Promise<void> => accountRequest(account.serverUrl, `/api/v2/auth/${all ? 'logout-all' : 'logout'}`, account.access_token, 'POST');
export const changePassword = (account: SignedIn, data: ChangePassword): Promise<void> => accountRequest(account.serverUrl, '/api/v2/auth/password', account.access_token, 'POST', data);
export const updateProfile = (account: SignedIn, data: ProfilePatch): Promise<Profile> => accountRequest(account.serverUrl, '/api/v2/profile', account.access_token, 'PATCH', data);
export const loadProfile = (account: Pick<SignedIn, 'serverUrl' | 'access_token'>): Promise<Profile> => accountRequest(account.serverUrl, '/api/v2/profile', account.access_token);
export const loadStats = (account: SignedIn): Promise<Stats> => accountRequest(account.serverUrl, '/api/v2/profile/stats', account.access_token);
export const loadHistory = (account: SignedIn, before?: string): Promise<History> => accountRequest(account.serverUrl, `/api/v2/profile/results?limit=10${before ? `&before=${encodeURIComponent(before)}` : ''}`, account.access_token);
export const issueTicket = (base: string, token: string): Promise<WebSocketTicket> => accountRequest(base, '/api/v2/auth/ws-ticket', token, 'POST');

export function passwordProblem(password: string): string | null {
  if ([...password].length < 12) return 'Choisis un mot de passe d’au moins 12 caractères.';
  if (new TextEncoder().encode(password).length > 128) return 'Le mot de passe dépasse 128 octets. Raccourcis-le.';
  return null;
}
