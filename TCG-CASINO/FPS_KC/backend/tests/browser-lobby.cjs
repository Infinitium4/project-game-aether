// Two isolated browser contexts exercise the actual lobby, sockets and rendered match.
const assert = require('node:assert/strict');
const { chromium } = require('../.tools/browser/node_modules/playwright');
(async () => {
  const url = process.env.KC_E2E_URL || 'http://127.0.0.1:5173';
  const server = process.env.KC_E2E_SERVER || 'http://127.0.0.1:3000';
  assert.equal(new URL(url).hostname, '127.0.0.1');
  assert.ok(process.env.KC_E2E_USERNAME_TWO && process.env.KC_E2E_PASSWORD_TWO);
  const browser = await chromium.launch({ headless: true,
    executablePath: process.env.KC_BROWSER || (process.platform === 'win32' ? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' : chromium.executablePath()),
  });
  const contextA = await browser.newContext({ viewport: { width: 1440, height: 1050 }, deviceScaleFactor: 2 });
  const contextB = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const a = await contextA.newPage(), b = await contextB.newPage();
  const errors = [];
  const rosterSkins = [];
  a.on('websocket', socket => socket.on('framereceived', event => {
    try { const frame=JSON.parse(event.payload.toString()); if(frame.snapshot?.game?.roster) rosterSkins.push(...frame.snapshot.game.roster.map(p=>p.skin_id)); } catch {}
  }));
  for (const page of [a,b]) {
    page.setDefaultTimeout(20_000);
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(server => localStorage.setItem('kc-arena.server.v1', server), server);
  }
  const login = async (page, username, password) => {
    await page.goto(url);
    await page.getByLabel('Identifiant', { exact: true }).fill(username);
    await page.getByLabel('Mot de passe', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
    await page.getByRole('button', { name: 'Mon compte', exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: /Battle royale|Entraînement/ }).count(), 0);
    await page.getByRole('button', { name: /Rouge contre bleu/ }).click();
    await page.getByRole('button', { name: 'Squad', exact: true }).click();
    await page.getByRole('button', { name: /Dépôt de conteneurs/ }).click();
    assert.equal(await page.getByRole('button', { name: 'Squad', exact: true }).getAttribute('aria-pressed'), 'true');
  };
  try {
    await login(a, process.env.KC_E2E_USERNAME, process.env.KC_E2E_PASSWORD);
    await login(b, process.env.KC_E2E_USERNAME_TWO, process.env.KC_E2E_PASSWORD_TWO);
    await a.screenshot({ path: '.tools/lobby/desktop.png', fullPage: true });
    await b.locator('.arena-lobby').evaluate(element => element.scrollTo(0,0));
    await b.screenshot({ path: '.tools/lobby/mobile.png', fullPage: true });
    assert.ok(await b.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Mobile has no horizontal overflow');
    const createdResponse = a.waitForResponse(res => res.url().endsWith('/api/v2/matches') && res.request().method() === 'POST');
    const createOwn = a.getByRole('button', { name: 'Créer mon propre salon', exact: true });
    if (await createOwn.count()) await createOwn.click();
    else await a.getByRole('button', { name: 'Créer un salon', exact: true }).click();
    const created = await (await createdResponse).json();
    assert.equal(created.mode, 'red_vs_blue'); assert.equal(created.squad_size, 4);
    assert.equal(created.map_id, 'depot'); assert.equal(created.max_players, 8);
    const launch = a.getByRole('button', { name: 'Lancer la partie', exact: true });
    await launch.waitFor(); assert.ok(await launch.isDisabled(), 'One player cannot launch');
    await b.getByRole('button', { name: 'Rejoindre un salon', exact: true }).click({ timeout: 12_000 });
    await a.getByRole('status').filter({ hasText: '2 joueurs dans le salon' }).waitFor();
    assert.ok(await b.getByRole('button', { name: 'En attente du chef', exact: true }).isDisabled());
    await a.waitForTimeout(800);
    assert.equal((await (await a.request.get(server + '/api/v2/matches/' + created.match_id)).json()).status, 'waiting');
    await a.screenshot({ path: '.tools/lobby/waiting.png', fullPage: true });
    await launch.click();
    await a.getByRole('status').filter({ hasText: /Départ dans/ }).waitFor();
    await b.getByRole('status').filter({ hasText: /Départ dans/ }).waitFor();
    await a.locator('.game__canvas canvas').waitFor({ timeout: 30_000 });
    await b.locator('.game__canvas canvas').waitFor({ timeout: 30_000 });
    await a.locator('.nethud__bar').waitFor();
    await b.locator('.nethud__bar').waitFor();
    assert.ok(await a.locator('.game__canvas canvas').evaluate(canvas=>canvas.width*canvas.height<=2_400_001),'High-DPI gameplay respects the automatic pixel budget');
    assert.ok(rosterSkins.includes(process.env.KC_E2E_EXPECT_SKIN || 'scout'), 'Equipped outfit is sent by the authoritative multiplayer server');
    await a.screenshot({ path: '.tools/lobby/multiplayer.png', fullPage: true });
    assert.equal((await (await a.request.get(server + '/api/v2/matches/' + created.match_id)).json()).map_id, 'depot');
    assert.deepEqual(errors, []);
    await contextB.close();
    await a.getByText('VICTOIRE', { exact: true }).waitFor();
    await a.getByText(process.env.KC_E2E_USERNAME_TWO, { exact: false }).waitFor();
    await a.waitForFunction(() => !document.pointerLockElement);
    await a.getByRole('button', { name: 'Quitter la partie', exact: true }).click();
    await a.getByRole('button', { name: 'Mon compte', exact: true }).waitFor();
    assert.equal(await a.getByRole('button', { name: 'Squad', exact: true }).getAttribute('aria-pressed'), 'true');
    console.log('PASS: desktop/mobile lobby, mode/map/squad selection, two real accounts, manual host launch, rendered multiplayer, victory and return to lobby.');
  } catch (error) {
    await a.screenshot({ path: '.tools/lobby/failure-a.png', fullPage: true }).catch(() => {});
    await b.screenshot({ path: '.tools/lobby/failure-b.png', fullPage: true }).catch(() => {});
    throw error;
  } finally { await browser.close(); }
})().catch(error => { console.error(error.message); process.exitCode=1; });
