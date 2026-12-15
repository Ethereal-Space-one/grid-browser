
const assert=require('node:assert/strict'), fs=require('node:fs'),os=require('node:os'),path=require('node:path'), cp=require('node:child_process');
const sample='SQLite 和 PostgreSQL 有什么不同？';
const expected={saved:[sample],pages:[['https://sqlite.org/whentouse.html','受控网页']]};
if(!process.versions.electron){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'grid-favorites-test-'));
 try{
   for(const phase of ['add','remove','failure']){
     const env={...process.env,GRID_EXPLORE_SAMPLE:'1',GRID_FAV_PROFILE:dir,GRID_FAV_PHASE:phase};
     for(const k of ['GRID_SEARCH_API_KEY','GRID_MODEL_API_KEY','DEEPSEEK_API_KEY','DeepSeek_ApiKeyN'])delete env[k];
     const flags=process.platform==='linux'?['--ozone-platform=headless','--disable-gpu']:[];
     const run=cp.spawnSync(require('electron'),[...flags,__filename],{env,stdio:'inherit',timeout:30000});
     if(run.error)throw run.error;
     assert.equal(run.signal,phase==='failure'?null:'SIGKILL',phase);
     if(phase==='failure')assert.equal(run.status,0);
     assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir,'search-branches-preview','explore-sample-favorites.json'),'utf8')),phase==='add'?expected:{saved:[],pages:[]});
   }
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
 console.log('PASS question and page add/remove at visible acknowledgement boundary; immediate forced exit; failed save not acknowledged');
}else{
 const {app,BrowserWindow,session,ipcMain}=require('electron');
 app.setPath('userData',process.env.GRID_FAV_PROFILE);
 let saves=0, searches=0, fail=false;
 const handle=ipcMain.handle.bind(ipcMain);
 ipcMain.handle=(name,f)=>handle(name,(...a)=>{
   if(name==='explore:favorites-save'){saves++;if(fail)throw new Error('fixture storage failure');}
   if(name==='explore:search')searches++;
   return f(...a);
 });
 require('../dist/explore/main.js');
 async function until(fn,msg){for(let i=0;i<200;i++){if(await fn())return;await new Promise(r=>setTimeout(r,30));}throw Error(msg);}
 app.whenReady().then(async()=>{
   session.fromPartition('persist:grid-search-branches').protocol.handle('https',()=>new Response('<title>受控网页</title><p>只读 Fixture</p>',{headers:{'content-type':'text/html; charset=utf-8'}}));
   let w;await until(()=>{w=BrowserWindow.getAllWindows()[0];return w&&!w.webContents.isLoading();},'window');
   const run=s=>w.webContents.executeJavaScript(s),click=id=>run('document.getElementById('+JSON.stringify(id)+').click();true');
   await until(()=>run('!document.querySelector("#query").disabled'),'ready');
   assert.equal(searches,0);
   const phase=process.env.GRID_FAV_PHASE;
   if(phase==='remove'){
     await click('favorites');
     assert.match(await run('document.querySelector("#saved-list").textContent'),/受控网页/);
     assert.match(await run('document.querySelector("#saved-list").textContent'),/SQLite/);
     await click('favorites');
   }
   await run('(()=>{const f=document.querySelector("#query");f.value='+JSON.stringify(sample)+';f.dispatchEvent(new Event("input"));f.form.requestSubmit();return true;})()');
   await until(()=>run('!!document.querySelector("#sources li button")'),'sources');
   await click('favorites');
   await until(()=>run('!document.querySelector("#save").disabled'),'save enabled');
   if(phase==='failure'){
     fail=true;await click('save');
     await until(()=>run('document.querySelector("#favorite-status").textContent.includes("未能保存")'),'error');
     assert.equal(await run('document.querySelector("#favorites").classList.contains("saved")'),false);
     assert.equal(saves,1);app.exit(0);return;
   }
   await click('save');
   await until(()=>run('document.querySelector("#favorite-status").textContent==="收藏已更新"'),'query ack');
   assert.equal(await run('document.querySelector("#favorites").classList.contains("saved")'),phase==='add');
   await click('favorites');
   await run('document.querySelector("#sources li button").click();true');
   await until(()=>run('!document.querySelector("#save-page").disabled'),'ready page');
   assert.equal(await run('document.querySelector("#save-page").getAttribute("aria-pressed")'),phase==='remove'?'true':'false');
   await click('save-page');
   await until(()=>run('document.querySelector("#page-favorite-status").textContent==="收藏已更新"'),'page ack');
   assert.equal(await run('document.querySelector("#save-page").getAttribute("aria-pressed")'),phase==='add'?'true':'false');
   assert.equal(saves,2);process.kill(process.pid,'SIGKILL');
 }).catch(e=>{console.error(e);app.exit(1);});
 setTimeout(()=>app.exit(1),25000).unref();
}