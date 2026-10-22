import { afterEach, describe, expect, it, vi } from 'vitest';
import { accountRequest, accountServer, passwordProblem, signIn } from './accounts';

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('comptes et secrets', () => {
  it('refuse un transport HTTP distant avant tout envoi de mot de passe', async () => {
    vi.stubEnv('VITE_ACCOUNT_HTTP_ORIGIN', '');
    const fetch = vi.fn(); vi.stubGlobal('fetch',fetch);
    await expect(signIn('http://172.16.120.115',{username:'Player',password:'Never transmitted 42'},false)).rejects.toMatchObject({code:'https_required'});
    expect(fetch).not.toHaveBeenCalled();
    expect(accountServer('https://game.example/')).toBe('https://game.example');
    expect(accountServer('http://127.0.0.1:5180')).toBe('http://127.0.0.1:5180');
    for (const invalid of ['https://user:secret@example.com','https://game.example/?token=x','https://game.example/path','ftp://localhost']) expect(() => accountServer(invalid)).toThrow();
  });
  it('refuse aussi l’ancienne exception HTTP de la VM', async () => {
    vi.stubEnv('VITE_ACCOUNT_HTTP_ORIGIN', 'http://172.16.120.115');
    vi.stubGlobal('location', { origin: 'http://172.16.120.115' });
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ access_token: 'token', profile: { username: 'player' } }), { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    await expect(signIn('http://172.16.120.115', { username: 'Player', password: 'Account password 42' }, true)).rejects.toMatchObject({ code: 'https_required' });
    expect(fetch).not.toHaveBeenCalled();
    expect(() => accountServer('http://172.16.120.116')).toThrow();
    vi.stubGlobal('location', { origin: 'http://other.example' });
    expect(() => accountServer('http://172.16.120.115')).toThrow();
  });
  it('garde les espaces du mot de passe et utilise uniquement le header Bearer', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({access_token:'server-token',profile:{username:'player'}}),{status:200}));
    vi.stubGlobal('fetch',fetch);
    await signIn('http://localhost:5180',{username:'Player',password:'  Exact password 42  '},false);
    expect(JSON.parse(fetch.mock.calls[0][1].body).password).toBe('  Exact password 42  ');
    await accountRequest('http://localhost:5180','/api/v2/profile','secret-token');
    const [url,init]=fetch.mock.calls[1];
    expect(url).not.toContain('secret-token'); expect(init.headers.Authorization).toBe('Bearer secret-token');
    expect(init.cache).toBe('no-store'); expect(init.credentials).toBe('include'); expect(init.redirect).toBe('error');
    expect(init.headers['X-FPS-Browser-Session']).toBe('1');
  });
  it('signale les refus du serveur et respecte la limite UTF-8 des mots de passe', async () => {
    vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response(JSON.stringify({error:{code:'invalid_credentials'}}),{status:401})));
    await expect(signIn('http://localhost:5180',{username:'Player',password:'wrong'},false)).rejects.toMatchObject({code:'invalid_credentials',message:'Identifiant ou mot de passe incorrect.'});
    expect(passwordProblem('short')).not.toBeNull(); expect(passwordProblem('é'.repeat(65))).not.toBeNull(); expect(passwordProblem('a long enough password')).toBeNull();
  });
});
