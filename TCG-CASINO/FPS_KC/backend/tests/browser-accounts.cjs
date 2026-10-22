// Optional browser check against the local app and an isolated *_test database.
// Install Playwright in backend/.tools/browser; no browser dependency enters the app.
const assert = require('node:assert/strict');
const { chromium } = require('../.tools/browser/node_modules/playwright');

(async () => {
  const url = process.env.KC_E2E_URL || 'http://127.0.0.1:5173';
  assert.equal(new URL(url).hostname, '127.0.0.1', 'This check only targets the local test app');
  const browser = await chromium.launch({
    executablePath: process.env.KC_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
  page.setDefaultTimeout(20_000);
  const username = `e2e_${Date.now()}`;
  const password = 'Browser test password 42';
  const replacement = 'Replacement browser password 73';
  const sentTypes = [];
  page.on('websocket', (socket) => socket.on('framesent', ({ payload }) => {
    try { sentTypes.push(JSON.parse(payload.toString()).type); } catch { /* control frame */ }
  }));
  try {
    await page.goto(url);
    assert.equal(await page.getByLabel('Serveur', { exact: true }).count(), 0);
    await page.screenshot({ path: 'backend/.tools/login-accounts.png', fullPage: true });
    await page.getByRole('button', { name: 'Créer un compte', exact: true }).click();
    await page.getByLabel('Identifiant', { exact: true }).fill(username);
    await page.getByLabel('Mot de passe', { exact: true }).fill(password);
    await page.getByLabel('Confirmer le mot de passe', { exact: true }).fill(password);
    // Registration now needs a random server-side captcha: pause here and type it in a headed run.
    await page.getByLabel('Code de vérification', { exact: true }).waitFor();
    await page.pause();
    await page.getByRole('button', { name: 'Créer mon compte', exact: true }).click();
    await page.getByRole('button', { name: /^Mon compte/ }).waitFor();
    assert.equal(await page.evaluate(() => Object.values(localStorage).some((value) => /access_token|Browser test password/.test(value))), false);
    await page.getByRole('button', { name: /^Multijoueur/ }).click();
    await page.getByRole('button', { name: 'Créer et rejoindre', exact: true }).click();
    await page.getByRole('button', { name: 'Quitter la partie', exact: true }).waitFor({ timeout: 40_000 });
    assert.deepEqual(sentTypes.slice(0, 2), ['authenticate', 'join']);
    await page.getByRole('button', { name: 'Quitter la partie', exact: true }).click();
    await page.getByRole('button', { name: 'Retour', exact: true }).click();
    await page.getByRole('button', { name: /^Mon compte/ }).click();
    await page.getByLabel('Pseudo en jeu').fill('Browser Player');
    await page.getByLabel('Bio', { exact: true }).fill('Persistent browser profile');
    await page.getByRole('button', { name: 'Enregistrer le profil', exact: true }).click();
    await page.getByText('Profil enregistré.', { exact: true }).waitFor();
    await page.screenshot({ path: 'backend/.tools/profile-accounts.png', fullPage: true });
    await page.getByLabel('Mot de passe actuel', { exact: true }).fill(password);
    await page.getByLabel('Nouveau mot de passe', { exact: true }).fill(replacement);
    await page.getByLabel('Confirmer le nouveau mot de passe', { exact: true }).fill(replacement);
    await page.getByRole('button', { name: 'Modifier le mot de passe', exact: true }).click();
    await page.getByRole('heading', { name: 'Connexion', exact: true }).waitFor();
    await page.getByLabel('Identifiant', { exact: true }).fill(username);
    await page.getByLabel('Mot de passe', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
    await page.getByText('Identifiant ou mot de passe incorrect.', { exact: true }).waitFor();
    await page.getByLabel('Mot de passe', { exact: true }).fill(replacement);
    await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
    await page.getByRole('button', { name: /^Mon compte/ }).click();
    await page.waitForFunction(() => [...document.querySelectorAll('input')].some((input) => input.value === 'Persistent browser profile'));
    assert.equal(await page.getByLabel('Pseudo en jeu').inputValue(), 'Browser Player');
    await page.getByRole('button', { name: 'Déconnecter toutes les sessions', exact: true }).click();
    await page.getByRole('heading', { name: 'Connexion', exact: true }).waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: 'backend/.tools/login-accounts-mobile.png', fullPage: true });
    assert.equal(await page.getByRole('button', { name: 'Jouer en invité', exact: true }).count(), 0);
    console.log('Browser accounts: registration, authenticated multiplayer, persistent profile, password change, old-password rejection, logout-all, no guest access passed.');
  } catch (error) {
    await page.screenshot({ path: 'backend/.tools/accounts-failure.png', fullPage: true }).catch(() => {});
    throw error;
  } finally { await browser.close(); }
})().catch((error) => { console.error(error.message); process.exitCode = 1; });
