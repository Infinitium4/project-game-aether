// Actual cookies, PostgreSQL wallet and rendered original 3D outfits. Only isolated test servers.
const assert = require('node:assert/strict');
const { chromium } = require('../.tools/browser/node_modules/playwright');
(async () => {
  const url=process.env.KC_E2E_URL || 'http://127.0.0.1:5173';
  const server=process.env.KC_E2E_SERVER || 'http://127.0.0.1:3000';
  assert.equal(new URL(url).hostname,'127.0.0.1');
  assert.equal(new URL(server).hostname,'127.0.0.1');
  const browser=await chromium.launch({headless:true,executablePath:process.env.KC_BROWSER || (process.platform==='win32' ? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' : chromium.executablePath())});
  const page=await browser.newPage({viewport:{width:1440,height:1050}});
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(15000);
  try {
    await page.addInitScript(server=>localStorage.setItem('kc-arena.server.v1',server),server);
    await page.goto(url);
    await page.getByLabel('Identifiant',{exact:true}).fill(process.env.KC_E2E_USERNAME);
    await page.getByLabel('Mot de passe',{exact:true}).fill(process.env.KC_E2E_PASSWORD);
    await page.getByRole('button',{name:'Se connecter',exact:true}).click();
    await page.getByRole('button',{name:/Passe de combat/}).click();
    await page.getByLabel('Solde : 150 Crédits KC',{exact:true}).waitFor();
    assert.equal(await page.locator('.pass-reward').count(),12);
    assert.ok(await page.getByRole('button',{name:'Verrouillé palier 12',exact:true}).isDisabled());
    await page.getByRole('button',{name:'Récupérer palier 1',exact:true}).click();
    await page.getByLabel('Solde : 250 Crédits KC',{exact:true}).waitFor();
    assert.ok(await page.getByRole('button',{name:'Récupéré palier 1',exact:true}).isDisabled());
    await page.screenshot({path:'.tools/economy/pass-desktop.png',fullPage:true});
    await page.getByRole('button',{name:'Boutique',exact:true}).click();
    await page.getByRole('heading',{name:'Spectre',exact:true}).waitFor();
    await page.getByRole('button',{name:'Acheter Spectre · 250 crédits',exact:true}).click();
    await page.getByLabel('Solde : 0 Crédits KC',{exact:true}).waitFor();
    await page.getByRole('button',{name:'Équiper Spectre',exact:true}).click();
    await page.getByRole('button',{name:'✓ Tenue équipée',exact:true}).waitFor();
    await page.screenshot({path:'.tools/economy/phantom-desktop.png',fullPage:true});
    await page.getByRole('button',{name:/Épique Glacier 600 crédits/}).click();
    assert.ok(await page.getByRole('button',{name:'Acheter Glacier · 600 crédits',exact:true}).isDisabled());
    await page.getByRole('button',{name:'← Le salon',exact:true}).click();
    await page.getByRole('button',{name:'Casier',exact:true}).click();
    await page.getByRole('button',{name:/Rare Spectre ✓ Équipé/}).waitFor();
    await page.getByRole('button',{name:/Rare Spectre ✓ Équipé/}).click();
    await page.getByRole('button',{name:'✓ Tenue équipée',exact:true}).waitFor();
    await page.setViewportSize({width:390,height:844});
    await page.screenshot({path:'.tools/economy/locker-mobile.png',fullPage:true});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'No mobile overflow');
    assert.ok(await page.locator('.cosmetic-hub').evaluate(element=>element.scrollHeight>element.clientHeight),'Mobile content scrolls');
    // Reconnection validates the actual HttpOnly cookie, then reloads the server-owned wallet.
    await page.reload();
    await page.getByRole('button',{name:'Casier',exact:true}).click();
    await page.getByRole('button',{name:/Rare Spectre ✓ Équipé/}).waitFor();
    await page.getByLabel('Solde : 0 Crédits KC',{exact:true}).waitFor();
    await page.getByRole('button',{name:/Passe de combat/}).click();
    await page.getByRole('button',{name:'Récupéré palier 1',exact:true}).waitFor();
    const state=await page.evaluate(async server=>(await fetch(server+'/api/v2/profile/economy',{credentials:'include',headers:{'X-FPS-Browser-Session':'1'}})).json(),server);
    assert.equal(state.equipped_skin,'phantom');
    assert.deepEqual(state.claimed_tiers,[1]);
    assert.deepEqual(errors,[]);
    console.log('PASS: 12 tiers, welcome credits, single claim, purchase, equipment, insufficient funds, mobile scrolling and durable refresh.');
  } catch(error) {
    await page.screenshot({path:'.tools/economy/failure.png',fullPage:true}).catch(()=>{});
    throw error;
  } finally { await browser.close(); }
})().catch(error=>{console.error(error.message);process.exitCode=1});
