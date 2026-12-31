
const assert=require('node:assert/strict'), fs=require('node:fs'),os=require('node:os'),path=require('node:path'), cp=require('node:child_process');
const sample='SQLite 和 PostgreSQL 有什么不同？';
const expected={pages:[['https://sqlite.org/whentouse.html','受控网页']]};
if(!process.versions.electron){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'grid-favorites-test-'));
 try{
   let once;
   for(const phase of ['add','navigate','remove','failure','corrupt']){
     const favoriteFile=path.join(dir,'search-branches-preview','explore-sample-favorites.json');
     const corrupt=Buffer.concat([Buffer.from('{"saved":["'),Buffer.from([0xff]),Buffer.from('"],"pages":[]}')]);
     if(phase==='corrupt')fs.writeFileSync(favoriteFile,corrupt);
     const env={...process.env,GRID_EXPLORE_SAMPLE:'1',GRID_FAV_PROFILE:dir,GRID_FAV_PHASE:phase};
     for(const k of ['GRID_SEARCH_API_KEY','GRID_MODEL_API_KEY','DEEPSEEK_API_KEY','DeepSeek_ApiKeyN'])delete env[k];
     const flags=process.platform==='linux'?['--ozone-platform=headless','--disable-gpu']:[];
     const file=path.join(dir,'search-branches-preview','explore-sample-workspace.json');
     const old=phase==='navigate'?fs.readFileSync(file):null;
     const run=cp.spawnSync(require('electron'),[...flags,__filename],{env,stdio:'inherit',timeout:30000});
     if(old)fs.writeFileSync(file,old);
     if(run.error)throw run.error;
     assert.equal(run.signal,['failure','navigate','corrupt'].includes(phase)?null:'SIGKILL',phase);
     if(['failure','navigate','corrupt'].includes(phase))assert.equal(run.status,0);
     const profile=path.join(dir,'search-branches-preview');
     if(phase==='corrupt'){assert.deepEqual(fs.readFileSync(favoriteFile),corrupt);continue;}
     const disk=JSON.parse(fs.readFileSync(path.join(profile,'explore-sample-favorites.json'),'utf8'));
     if(phase==='add'){
       const workspace=JSON.parse(fs.readFileSync(path.join(profile,'explore-sample-workspace.json'),'utf8'));
       const tab=workspace.tabs.find(t=>t.id===workspace.active);
       once={...expected,saved:[{query:sample,tabId:tab.id,roundId:tab.current}]};
     }
     assert.deepEqual(disk,['add','navigate'].includes(phase)?once:{saved:[],pages:[]});
   }
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
 console.log('PASS exact favorite recovery without search, explicit rerun and durable question/page add/remove acknowledgement');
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
   if(phase==='corrupt'){
     await click('favorites');
     assert.match(await run('document.querySelector("#saved-list").textContent'),/收藏暂不可用/);
     await click('favorites');
     await click('add');
     await run('(()=>{const f=document.querySelector("#query");f.value='+JSON.stringify(sample)+';f.dispatchEvent(new Event("input"));f.form.requestSubmit();return true;})()');
     await until(()=>run('document.querySelectorAll("#sources li").length===4'),'ordinary search survives corrupted favorites');
     await click('favorites');
     assert.equal(await run('document.querySelector("#save").disabled'),true);
     assert.equal(saves,0);
     app.exit(0);return;
   }
   if(phase==='navigate'){
     const read=()=>JSON.parse(fs.readFileSync(path.join(process.env.GRID_FAV_PROFILE,'search-branches-preview','explore-sample-workspace.json'),'utf8'));
     const original=read().active;
     const favorites=()=>run('document.querySelector("#saved-list .entry").textContent');
     const selectFavorite=()=>run('document.querySelector("#saved-list .entry").click();true');
     await click('add');
     await run('(()=>{const f=document.querySelector("#query");f.value='+JSON.stringify(sample)+';f.dispatchEvent(new Event("input"));f.form.requestSubmit();return true;})()');
     await until(()=>run('document.querySelectorAll("#sources li").length===4'),'duplicate query');
     assert.equal(searches,1);
     await click('favorites');assert.match(await favorites(),/回到上次/);await selectFavorite();
     await until(async()=>await run('window.gridFlushWorkspace()')&&read().active===original,'exact active round');
     assert.equal(searches,1);
     await run('document.querySelector(".tab-item.selected .tab-close").click();true');
     await until(()=>read().closed?.some(t=>t.id===original),'closed original');
     await click('favorites');assert.match(await favorites(),/回到上次/);await selectFavorite();
     await until(()=>read().active===original&&!read().closed?.some(t=>t.id===original),'closed recovery');
     assert.equal(searches,1);
     await click('settings');await click('reset-workspace');await click('reset-submit');
     await until(()=>run('!document.querySelector("#reset-confirm").open'),'reset');
     await click('favorites');assert.match(await favorites(),/重新检索/);assert.equal(searches,1);
     await selectFavorite();
     await until(()=>searches===2,'explicit rerun');
     app.exit(0);return;
   }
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