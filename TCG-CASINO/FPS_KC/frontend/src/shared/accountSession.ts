import { accountRequest, accountServer, type SignedIn } from './accounts';
import type { Session } from '../../../contracts/accounts';

const KEY = 'kc.account-session.v2';
const LEGACY_KEY = 'kc.account-session.v1';
export type StoredAccountSession = Pick<SignedIn, 'serverUrl' | 'expires_at'> & { access_token?: string };

/** Keep non-secret connection metadata only; the credential is an HttpOnly cookie. */
export function saveAccountSession(account: StoredAccountSession | null): void {
  try {
    if (!account) { sessionStorage.removeItem(KEY); sessionStorage.removeItem(LEGACY_KEY); return; }
    const { serverUrl, expires_at } = account;
    sessionStorage.setItem(KEY, JSON.stringify({ serverUrl, expires_at }));
    sessionStorage.removeItem(LEGACY_KEY);
  } catch { /* Storage can be disabled; the current in-memory session still works. */ }
}

export function readAccountSession(): StoredAccountSession | null {
  try {
    const current = sessionStorage.getItem(KEY);
    const raw = current ?? sessionStorage.getItem(LEGACY_KEY);
    if (!raw) return null;
    const saved: unknown = JSON.parse(raw);
    if (!saved || typeof saved !== 'object') throw new Error('Invalid session');
    const { serverUrl, access_token, expires_at } = saved as Partial<StoredAccountSession>;
    if (typeof serverUrl !== 'string' || (!current && (typeof access_token !== 'string' || !access_token))
      || typeof expires_at !== 'string' || !Number.isFinite(Date.parse(expires_at))
      || Date.parse(expires_at) <= Date.now()) throw new Error('Invalid or expired session');
    return { serverUrl: accountServer(serverUrl), expires_at, ...(!current ? { access_token } : {}) };
  } catch {
    saveAccountSession(null);
    return null;
  }
}

/** Validate the HttpOnly cookie; legacy credentials are migrated once, without persisting them. */
export async function restoreAccountSession(saved: StoredAccountSession): Promise<SignedIn> {
  const session = await accountRequest<Session>(saved.serverUrl, '/api/v2/auth/session', saved.access_token);
  return { ...session, serverUrl: saved.serverUrl };
}
