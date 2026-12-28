'use strict';
const {chromium}=require('playwright'), assert=require('node:assert/strict');
const path=require('node:url').pathToFileURL(require.resolve('../colors.html')).href;
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME||undefined,args:['--no-sandbox']});
 try{
  for(const width of [1366,390]){
   const p=await browser.newPage({viewport:{width,height:850},hasTouch:width<500});
   p.setDefaultTimeout(3000);
   const errors=[];p.on('pageerror',e=>errors.push(e.message));await p.goto(path);
   const click=q=>p.locator(q).first().click();
   const png=await p.evaluate(()=>$('lines').toDataURL().split(',')[1]);
   await p.setInputFiles('#file',{name:'line.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
   await p.waitForTimeout(100);
   assert.deepEqual(await p.evaluate(()=>[spots.length,missing.length]),[1,3]);
   await click('#bridge');assert.equal(await p.evaluate(()=>missing.length),2);await click('#bridge');
   const originalLine=await p.evaluate(()=>$('lines').toDataURL());
   await click('#label2');const v=p.locator('#mix'),r=await v.boundingBox();
   await v.click({position:{x:r.width*.5,y:r.height*.17}});
   await p.locator('#color2').fill('#113344');
   assert.equal(await p.evaluate(()=>missing.length),2);
   assert.deepEqual(await p.evaluate(()=>[...ctx(colors()).getImageData(150,40,1,1).data]),[17,51,68,255]);
   assert.equal(await p.evaluate(()=>$('lines').toDataURL()),originalLine);
   async function file(q){
     const save=p.waitForEvent('download');await click(q);
     return require('node:fs').readFileSync(await (await save).path());
   }
   const {parseProject}=await import('../src/io/project-file.js');
   const data=parseProject((await file('#project')).toString());
   assert.deepEqual(data.layers.map(l=>l.name),['肌','髪','服','線画']);
   assert.equal(data.layers.at(-1).dataURL,originalLine);
   const saved=await file('#work');await p.reload();
   await p.setInputFiles('#file',{name:'colors.json',mimeType:'application/json',buffer:saved});
   await p.waitForFunction(()=>missing.length===2);
   assert.equal(await p.inputValue('#color2'),'#113344');

   assert.deepEqual(errors,[]);
   assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   await p.close();
  }
 } finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
