import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readAccountSession, restoreAccountSession, saveAccountSession } from './accountSession';
import type { SignedIn } from './accounts';

const key = 'kc.account-session.v2';
const legacyKey = 'kc.account-session.v1';
const values = new Map<string, string>();
const account: SignedIn = {
  serverUrl: 'http://127.0.0.1:3000', access_token: '', token_type: 'Bearer',
  expires_at: '2099-01-01T00:00:00Z',
  profile: { is_admin: false, user_id: 'player-id', username: 'player', display_name: 'Player', bio: '',
    avatar_color: '#abcdef', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' },
};
const metadata = { serverUrl: account.serverUrl, expires_at: account.expires_at };

beforeEach(() => {
  values.clear();
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('session après actualisation', () => {
  it('ne stocke aucun secret ni profil et efface les anciens jetons', () => {
    values.set(legacyKey, JSON.stringify({ ...account, access_token: 'legacy-secret' }));
    saveAccountSession({ ...account, access_token: 'never-stored', password: 'never-stored' } as SignedIn);
    expect(JSON.parse(values.get(key)!)).toEqual(metadata);
    expect(readAccountSession()).toEqual(metadata);
    expect(values.has(legacyKey)).toBe(false);
    saveAccountSession(null);
    expect(readAccountSession()).toBeNull();
    expect(values.size).toBe(0);
  });

  it('efface une session expirée, malformée ou sur un transport non autorisé', () => {
    for (const raw of ['{', 'null', '{}',
      JSON.stringify({ ...metadata, expires_at: '2000-01-01T00:00:00Z' }),
      JSON.stringify({ ...metadata, expires_at: 'invalid date' }),
      JSON.stringify({ ...metadata, serverUrl: 'http://untrusted.example' }),
    ]) {
      values.set(key, raw);
      expect(readAccountSession()).toBeNull();
      expect(values.has(key)).toBe(false);
    }
  });

  it('vérifie le cookie avec le serveur et récupère le profil à jour', async () => {
    saveAccountSession(account);
    const restored = { ...account, profile: { ...account.profile, display_name: 'Updated player' } };
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify(restored), { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    await expect(restoreAccountSession(readAccountSession()!)).resolves.toEqual(restored);
    expect(fetch.mock.calls[0][0]).toBe('http://127.0.0.1:3000/api/v2/auth/session');
    expect(fetch.mock.calls[0][1].headers.Authorization).toBeUndefined();
    expect(fetch.mock.calls[0][1].credentials).toBe('include');
    expect(fetch.mock.calls[0][1].headers['X-FPS-Browser-Session']).toBe('1');
  });

  it('migre une fois le jeton de l’ancienne version vers le cookie', async () => {
    values.set(legacyKey, JSON.stringify({ ...account, access_token: 'legacy-token' }));
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify(account), { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    const restored = await restoreAccountSession(readAccountSession()!);
    expect(fetch.mock.calls[0][1].headers.Authorization).toBe('Bearer legacy-token');
    saveAccountSession(restored);
    expect(values.has(legacyKey)).toBe(false);
    expect(readAccountSession()).toEqual(metadata);
  });

  it('refuse une session révoquée et laisse une panne réseau réessayable', async () => {
    saveAccountSession(account);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: { code: 'unauthorized' } }), { status: 401 })));
    await expect(restoreAccountSession(readAccountSession()!)).rejects.toMatchObject({ code: 'unauthorized' });
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Offline')));
    await expect(restoreAccountSession(readAccountSession()!)).rejects.toMatchObject({ code: 'unreachable' });
    expect(readAccountSession()).toEqual(metadata);
  });

  it('reste utilisable lorsque le navigateur interdit le stockage', () => {
    vi.stubGlobal('sessionStorage', {
      getItem() { throw new Error('Disabled'); }, setItem() { throw new Error('Disabled'); }, removeItem() { throw new Error('Disabled'); },
    });
    expect(() => saveAccountSession(account)).not.toThrow();
    expect(readAccountSession()).toBeNull();
  });
});
