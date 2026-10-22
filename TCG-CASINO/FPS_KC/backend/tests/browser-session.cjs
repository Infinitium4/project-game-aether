// Login fixture and isolated *_test database are prepared by check_session_browser.sh.
const assert = require('node:assert/strict');
const { chromium } = require('../.tools/browser/node_modules/playwright');

(async () => {
  const url = process.env.KC_E2E_URL || 'http://127.0.0.1:5173';
  const server = process.env.KC_E2E_SERVER || 'http://127.0.0.1:3000';
  const username = process.env.KC_E2E_USERNAME;
  const password = process.env.KC_E2E_PASSWORD;
  assert.equal(new URL(url).hostname, '127.0.0.1', 'Use the isolated local app');
  assert.ok(username && password, 'Provide the isolated test account credentials');
  const browser = await chromium.launch({
    executablePath: process.env.KC_BROWSER || (process.platform === 'win32'
      ? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' : chromium.executablePath()),
    headless: true,
  });
  const page = await browser.newPage();
  page.setDefaultTimeout(20_000);
  await page.addInitScript(server => localStorage.setItem('kc-arena.server.v1', server), server);
  const key = 'kc.account-session.v2';
  const menu = () => page.getByRole('button', { name: /^Mon compte/ });
  const loginScreen = () => page.getByRole('heading', { name: 'Connexion', exact: true });
  const login = async () => {
    await page.getByLabel('Identifiant', { exact: true }).fill(username);
    await page.getByLabel('Mot de passe', { exact: true }).fill(password);
    const response = page.waitForResponse(res => res.url().endsWith('/api/v2/auth/login') && res.request().method() === 'POST');
    await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
    assert.equal((await (await response).json()).access_token, '', 'No browser credential in JSON');
    await menu().waitFor();
  };
  const sessionCookie = async () => (await page.context().cookies(`${server}/api/v2/auth/session`)).find(cookie => cookie.name === 'fps_kc_session');
  try {
    await page.goto(url);
    await login();
    const cookie = await sessionCookie();
    assert.ok(cookie?.httpOnly);
    assert.equal(cookie.sameSite, 'Strict');
    assert.equal(cookie.path, '/api/v2');
    assert.equal(await page.evaluate(() => document.cookie.includes('fps_kc_session')), false);
    assert.equal(await page.evaluate(({ password, token }) => [...Object.values(localStorage), ...Object.values(sessionStorage)].some(value => value.includes(password) || value.includes(token) || value.includes('access_token')), { password, token: cookie.value }), false);

    const profileStatus = await page.evaluate(async ({ key }) => {
      const account = JSON.parse(sessionStorage.getItem(key));
      return (await fetch(`${account.serverUrl}/api/v2/profile`, {
        method: 'PATCH', credentials: 'include',
        headers: { 'X-FPS-Browser-Session': '1', 'Content-Type': 'application/json' },
        body: JSON.stringify({ display_name: 'Refresh Player' }),
      })).status;
    }, { key });
    assert.equal(profileStatus, 200);
    await page.reload();
    await menu().waitFor();
    await page.getByText(/Connecté : Refresh Player/).waitFor();
    console.log('PASS: HttpOnly cookie, no credential in storage/JSON, refresh validates the current profile.');

    // Authenticate a real game socket using a one-use ticket obtained with the cookie.
    const identity = await page.evaluate(async server => {
      const request = async (path, data) => {
        const res = await fetch(server + path, { method: 'POST', credentials: 'include',
          headers: { 'X-FPS-Browser-Session': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
        if (!res.ok) throw new Error(`Game API: ${res.status}`);
        return res.json();
      };
      const match = await request('/api/v2/matches', { name: 'Cookie session test', mode: 'deathmatch', squad_size: 1, team_count: 2, map_id: 'depot' });
      const { ticket } = await request('/api/v2/auth/ws-ticket');
      return new Promise((resolve, reject) => {
        const ws = new WebSocket(server.replace(/^http/, 'ws') + '/api/v2/ws');
        const timer = setTimeout(() => { ws.close(); reject(new Error('Game socket timed out')); }, 6000);
        ws.onerror = () => { clearTimeout(timer); reject(new Error('Game socket failed')); };
        ws.onmessage = ({ data }) => {
          const message = JSON.parse(data);
          const send = command => ws.send(JSON.stringify({ protocol_version: 2, ...command }));
          if (message.type === 'hello') send({ type: 'authenticate', ticket });
          if (message.type === 'authenticated') send({ type: 'join', match_id: match.match_id, display_name: 'Forged name' });
          if (message.type === 'joined') {
            clearTimeout(timer);
            resolve(message.snapshot.players[0].display_name);
            send({ type: 'leave' });
            ws.close();
          }
          if (message.type === 'error') { clearTimeout(timer); ws.close(); reject(new Error(message.error.code)); }
        };
      });
    }, server);
    assert.equal(identity, 'Refresh Player');
    console.log('PASS: account cookie creates the match and authenticates the game identity.');

    await page.route('**/api/v2/auth/session', route => route.abort());
    await page.reload();
    await loginScreen().waitFor();
    assert.notEqual(await page.evaluate(key => sessionStorage.getItem(key), key), null);
    await page.unroute('**/api/v2/auth/session');
    await page.reload();
    await menu().waitFor();

    await page.getByRole('button', { name: 'Déconnexion', exact: true }).click();
    await loginScreen().waitFor();
    assert.ok(!await sessionCookie(), 'Logout removes the browser cookie');
    await page.reload();
    await loginScreen().waitFor();
    assert.equal(await page.evaluate(key => sessionStorage.getItem(key), key), null);

    await login();
    const revoked = await sessionCookie();
    const logoutStatus = await page.evaluate(async server => (await fetch(`${server}/api/v2/auth/logout`, {
      method: 'POST', credentials: 'include', headers: { 'X-FPS-Browser-Session': '1' },
    })).status, server);
    assert.equal(logoutStatus, 204);
    await page.context().addCookies([revoked]);
    await page.reload();
    await loginScreen().waitFor();
    assert.equal(await page.evaluate(key => sessionStorage.getItem(key), key), null);
    assert.ok(!await sessionCookie(), 'A revoked cookie is cleared');

    await login();
    await page.evaluate(key => {
      const account = JSON.parse(sessionStorage.getItem(key));
      account.expires_at = '2000-01-01T00:00:00Z';
      sessionStorage.setItem(key, JSON.stringify(account));
    }, key);
    await page.reload();
    await loginScreen().waitFor();
    assert.equal(await page.evaluate(key => sessionStorage.getItem(key), key), null);
    console.log('PASS: network retry, logout, revoked sessions and expiry.');
  } catch (error) {
    await page.screenshot({ path: '.tools/session-failure.png', fullPage: true }).catch(() => {});
    throw error;
  } finally { await browser.close(); }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
