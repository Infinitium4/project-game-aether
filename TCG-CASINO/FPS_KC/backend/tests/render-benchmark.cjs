const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {chromium}=require('../.tools/browser/node_modules/playwright');
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.KC_BROWSER||(process.platform==='win32'?'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe':chromium.executablePath())});
 const page=await browser.newPage({viewport:{width:1280,height:720}});
 try{
  const url=process.env.KC_E2E_URL||'http://127.0.0.1:5173';
  assert.equal(new URL(url).hostname,'127.0.0.1');
  await page.goto(url);
  const results=[];
  for(const mapId of ['epsi-nantes','nantes-chateau','depot','range']){
   const result=await page.evaluate(async mapId=>{
    const THREE=await import('/node_modules/.vite/deps/three.js');
    const {Arena}=await import('/src/game/world/Arena.ts');
    const {getMap}=await import('/src/game/world/maps/index.ts');
    const {createCosmeticModel}=await import('/src/game/player/CosmeticModel.ts');
    const scene=new THREE.Scene();
    const renderer=new THREE.WebGLRenderer({antialias:true});
    renderer.setSize(1280,720);renderer.setPixelRatio(1);
    renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
    document.body.appendChild(renderer.domElement);
    const map=getMap(mapId),arena=new Arena(scene,'toon',map);
    const camera=new THREE.PerspectiveCamera(75,1280/720,.05,220);
    camera.position.set(20,15,25);camera.lookAt(0,0,0);
    const models=['scout','volt','bastion','ronin','solar','phantom','glacier'].map((id,i)=>{
     const model=createCosmeticModel(id);model.root.position.set((i-3)*2,0,0);scene.add(model.root);return model;
    });
    for(let i=0;i<3;i++)renderer.render(scene,camera);
    renderer.getContext().finish();
    const times=[];
    for(let i=0;i<12;i++){
     const start=performance.now();renderer.render(scene,camera);renderer.getContext().finish();times.push(performance.now()-start);
    }
    times.sort((a,b)=>a-b);
    const stats={mapId,blocks:map.blocks.length,calls:renderer.info.render.calls,triangles:renderer.info.render.triangles,geometries:renderer.info.memory.geometries,medianMs:times[6],p95Ms:times[11],gpu:renderer.getContext().getParameter(renderer.getContext().RENDERER)};
    models.forEach(m=>m.dispose());arena.dispose();renderer.dispose();renderer.forceContextLoss();renderer.domElement.remove();
    return stats;
   },mapId);
   results.push(result);console.log(JSON.stringify(result));
  }
  const file=process.argv[2]||'backend/.tools/performance/latest.json';
  fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.writeFileSync(file,JSON.stringify({viewport:'1280x720',dpr:1,results},null,2));
 }finally{await browser.close()}
})().catch(error=>{console.error(error.message);process.exitCode=1});
