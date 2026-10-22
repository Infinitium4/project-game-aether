const assert=require('node:assert/strict');
const {chromium}=require('../.tools/browser/node_modules/playwright');
(async()=>{
 const url=process.env.KC_E2E_URL||'http://127.0.0.1:5173';
 const server=process.env.KC_E2E_SERVER||'http://127.0.0.1:3000';
 assert.equal(new URL(url).hostname,'127.0.0.1');
 const browser=await chromium.launch({headless:true,executablePath:process.env.KC_BROWSER||(process.platform==='win32'?'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe':chromium.executablePath())});
 const page=await browser.newPage({viewport:{width:1440,height:1050}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 try{
  await page.addInitScript(server=>{
   localStorage.setItem('kc-arena.server.v1',server);
   window.__kcPerf={contexts:0,draws:0};
   const contexts=new WeakSet(),getContext=HTMLCanvasElement.prototype.getContext;
   HTMLCanvasElement.prototype.getContext=function(...args){const result=getContext.apply(this,args);if(result&&args[0].startsWith('webgl')&&!contexts.has(this)){contexts.add(this);window.__kcPerf.contexts++}return result};
   for(const type of [window.WebGLRenderingContext,window.WebGL2RenderingContext]) {
    if(!type)continue;
    for(const name of ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced']){
     const draw=type.prototype[name];if(!draw)continue;
     type.prototype[name]=function(...args){window.__kcPerf.draws++;return draw.apply(this,args)};
    }
   }
  },server);
  await page.goto(url);
  await page.getByLabel('Identifiant',{exact:true}).fill(process.env.KC_E2E_USERNAME);
  await page.getByLabel('Mot de passe',{exact:true}).fill(process.env.KC_E2E_PASSWORD);
  await page.getByRole('button',{name:'Se connecter',exact:true}).click();
  await page.getByRole('button',{name:'Casier',exact:true}).click();
  await page.locator('.cosmetic-showcase canvas').waitFor();
  await page.waitForTimeout(300);
  const contexts=await page.evaluate(()=>window.__kcPerf.contexts);
  for(const name of ['Volt','Bastion','Ronin','Hélios','Spectre','Glacier','Éclaireur']){
   await page.locator('.cosmetic-card').filter({hasText:name}).click();
   await page.getByRole('heading',{name,exact:true}).waitFor();
  }
  assert.equal(await page.evaluate(()=>window.__kcPerf.contexts),contexts,'Skin changes reuse the WebGL context');
  const draws=()=>page.evaluate(()=>window.__kcPerf.draws);
  const active=await draws();await page.waitForTimeout(600);assert.ok(await draws()>active);
  await page.locator('.cosmetic-showcase').evaluate(e=>e.style.display='none');
  await page.waitForTimeout(250);
  const hidden=await draws();await page.waitForTimeout(600);assert.equal(await draws(),hidden,'Offscreen preview stops drawing');
  await page.locator('.cosmetic-showcase').evaluate(e=>e.style.display='');
  await page.waitForTimeout(250);
  const shown=await draws();await page.waitForTimeout(600);assert.ok(await draws()>shown,'Preview resumes when visible');
  await page.emulateMedia({reducedMotion:'reduce'});await page.waitForTimeout(250);
  const reduced=await draws();await page.waitForTimeout(600);assert.equal(await draws(),reduced,'Reduced motion renders on demand');
  await page.getByRole('button',{name:'← Le salon',exact:true}).click();
  await page.getByRole('button',{name:'Paramètres',exact:true}).click();
  await page.getByLabel('Fluidité et qualité',{exact:true}).selectOption('performance');
  await page.getByRole('button',{name:'Retour',exact:true}).click();
  await page.reload();
  await page.getByRole('button',{name:'Paramètres',exact:true}).click();
  assert.equal(await page.getByLabel('Fluidité et qualité',{exact:true}).inputValue(),'performance');
  assert.deepEqual(errors,[]);
  console.log('PASS: one context across seven outfits, offscreen/reduced-motion suspension, resumed preview and persisted graphics settings.');
 }catch(error){await page.screenshot({path:'.tools/performance/browser-failure.png',fullPage:true}).catch(()=>{});throw error}
 finally{await browser.close()}
})().catch(error=>{console.error(error.message);process.exitCode=1});
