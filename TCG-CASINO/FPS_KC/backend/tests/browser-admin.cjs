// Real cookie sessions and PostgreSQL roles on an isolated local test server.
const assert=require('node:assert/strict');
const {randomBytes}=require('node:crypto');
const {chromium}=require('../.tools/browser/node_modules/playwright');
(async()=>{
 const url=process.env.KC_E2E_URL||'http://127.0.0.1:5173',server=process.env.KC_E2E_SERVER||'http://127.0.0.1:3000';
 assert.equal(new URL(url).hostname,'127.0.0.1');assert.equal(new URL(server).hostname,'127.0.0.1');
 const browser=await chromium.launch({headless:true,executablePath:process.env.KC_BROWSER||(process.platform==='win32'?'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe':chromium.executablePath())});
 const admin=await browser.newPage({viewport:{width:1440,height:1050}}),regular=await browser.newPage();
 const errors=[];admin.on('pageerror',e=>errors.push(e.message));regular.on('pageerror',e=>errors.push(e.message));
 const login=async(page,username,password)=>{page.setDefaultTimeout(20000);await page.addInitScript(s=>localStorage.setItem('kc-arena.server.v1',s),server);await page.goto(url);await page.getByLabel('Identifiant',{exact:true}).fill(username);await page.getByLabel('Mot de passe',{exact:true}).fill(password);await page.getByRole('button',{name:'Se connecter',exact:true}).click();await page.getByRole('button',{name:'Casier',exact:true}).waitFor()};
 const api=(page,path)=>page.evaluate(async({server,path})=>{const r=await fetch(server+'/api/v2/'+path,{credentials:'include',headers:{'X-FPS-Browser-Session':'1'}});return{status:r.status,body:await r.json()}},{server,path});
 try{
  await login(regular,process.env.KC_E2E_USERNAME_TWO,process.env.KC_E2E_PASSWORD_TWO);
  assert.equal(await regular.getByRole('button',{name:'Administration',exact:true}).count(),0);
  assert.equal((await api(regular,'control/overview')).status,403);
  await login(admin,process.env.KC_E2E_ADMIN_USERNAME,process.env.KC_E2E_ADMIN_PASSWORD);
  await admin.getByRole('button',{name:'Administration',exact:true}).click();
  await admin.getByRole('heading',{name:'Vue générale',exact:true}).waitFor();
  await admin.getByText('Disponible',{exact:false}).waitFor();
  await admin.screenshot({path:'.tools/admin/overview-desktop.png',fullPage:true});
  await admin.getByRole('button',{name:'Joueurs',exact:true}).click();
  await admin.getByRole('button',{name:'Créer un compte',exact:true}).click();
  const username='managed_'+randomBytes(6).toString('hex');const dialog=admin.getByRole('dialog');
  await dialog.getByLabel('Identifiant du nouveau compte').fill(username);await dialog.getByLabel('Pseudo du nouveau compte').fill('Joueur de test');
  await dialog.getByLabel('Mot de passe du nouveau compte').fill('Test-Admin-Only-7631!');await dialog.getByLabel('Motif de création').fill('Validation navigateur création');
  await dialog.getByRole('button',{name:'Créer le compte',exact:true}).click();await dialog.waitFor({state:'detached'});
  await admin.getByLabel('Rechercher un joueur').fill(username);await admin.getByRole('button',{name:'Gérer '+username,exact:true}).click();
  await dialog.getByLabel('Ajustement crédits').fill('250');await dialog.getByLabel('Ajustement XP').fill('1200');await dialog.getByLabel('Attribuer une tenue',{exact:true}).selectOption('solar');
  await dialog.getByLabel(/Motif de l/).fill('Validation navigateur progression');await dialog.getByRole('button',{name:'Enregistrer les modifications'}).click();await dialog.waitFor({state:'detached'});
  const managed=(await api(admin,'control/accounts?q='+username)).body.accounts[0];assert.equal(managed.coins,400);assert.equal(managed.xp,1200);assert.equal(managed.role,'user');
  await admin.getByRole('button',{name:'Laboratoire',exact:true}).click();
  const maps=['epsi-nantes','nantes-chateau','depot','range'];
  for(let i=0;i<maps.length;i++){
   await admin.locator('.control-map-grid button').nth(i).click();await admin.getByLabel('Mode du test',{exact:true}).selectOption(['deathmatch','red_vs_blue','capture_the_flag'][i%3]);
   const created=admin.waitForResponse(r=>r.url().endsWith('/control/practice')&&r.request().method()==='POST');
   await admin.getByRole('button',{name:'Tester seul cette carte',exact:true}).click();
   const room=await(await created).json();assert.equal(room.practice,true);assert.equal(room.min_players,1);assert.equal(room.max_players,1);assert.equal(room.map_id,maps[i]);
   await admin.getByRole('complementary',{name:'Outils de test admin'}).waitFor();
   await admin.evaluate(()=>document.exitPointerLock());
   await admin.getByRole('button',{name:'Retour au dashboard',exact:true}).waitFor();
   const publicRooms=(await api(regular,'matches')).body;
   assert.ok(!JSON.stringify(publicRooms).includes(room.match_id),'Private room absent from public discovery');
   assert.equal((await api(regular,'matches/'+room.match_id)).status,404);
   if(i===0){
    await admin.getByRole('button',{name:'Recharger les munitions'}).click();
    const god=admin.getByLabel('Invulnérabilité',{exact:true});await god.click();await assertEventually(()=>god.isChecked());assert.ok(await admin.getByRole('button',{name:'Simuler 75 dégâts'}).isDisabled());await god.click();await assertEventually(async()=>!(await god.isChecked()));
    await admin.getByRole('button',{name:'Simuler 75 dégâts'}).click();await admin.getByRole('button',{name:'Réapparaître',exact:true}).click();
    await admin.getByLabel(/Point d.apparition/).selectOption('23');await admin.getByRole('button',{name:'Se téléporter'}).click();
    await admin.getByLabel('Tenue du test',{exact:true}).selectOption('solar');await admin.getByRole('button',{name:'Appliquer la tenue au test'}).click();
    await admin.screenshot({path:'.tools/admin/practice-desktop.png',fullPage:true});
    await new Promise(resolve=>setTimeout(resolve,2200));
    assert.equal((await api(admin,'control/rooms')).body.rooms.find(r=>r.match_id===room.match_id).status,'running');
   }
   await admin.getByRole('button',{name:'Retour au dashboard',exact:true}).click();await admin.getByRole('heading',{name:'Laboratoire',exact:true}).waitFor();
  }
  const wallet=(await api(admin,'profile/economy')).body;assert.equal(wallet.coins,150);assert.equal(wallet.xp,0);assert.ok(!wallet.owned_skins.includes('solar'));
  await admin.getByRole('button',{name:'Journal',exact:true}).click();await admin.getByText('Validation navigateur progression',{exact:true}).first().waitFor();
  assert.ok(!JSON.stringify((await api(admin,'control/audit')).body).includes('Test-Admin-Only-7631!'));
  await admin.setViewportSize({width:390,height:844});await admin.getByRole('button',{name:'Laboratoire',exact:true}).click();
  await admin.screenshot({path:'.tools/admin/laboratory-mobile.png',fullPage:true});assert.ok(await admin.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.deepEqual(errors,[]);
  console.log('PASS: real role guard, account creation and progression, private solo launch on all four maps, tools, no progression rewards, audit and mobile layout.');
 }catch(error){await admin.screenshot({path:'.tools/admin/failure.png',fullPage:true}).catch(()=>{});throw error}finally{await browser.close()}
})().catch(error=>{console.error(error.message);process.exitCode=1});
async function assertEventually(test){for(let i=0;i<40;i++){if(await test())return;await new Promise(r=>setTimeout(r,100))}assert.fail('Expected condition did not become true')}
