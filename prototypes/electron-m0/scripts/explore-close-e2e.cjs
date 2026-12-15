'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const root='SQLite 和 PostgreSQL 有什么不同？';
const latest='关闭前的最新草稿！';
const malformed='{"version":99,"important":"original"}';
const dead='https://sqlite.org/grid-dead-fixture';
const other='https://www.postgresql.org/grid-kept-fixture';
if(!process.versions.electron){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'grid-close-test-'));
  try{
    for(const phase of ['close','reopen','corrupt','bookmarks','verify-bookmarks']){
      const profile=path.join(dir,phase==='corrupt'?'corrupt':'primary');
      const env={...process.env,GRID_EXPLORE_SAMPLE:'1',GRID_CLOSE_PROFILE:profile,GRID_CLOSE_PHASE:phase};
      for(const k of ['GRID_SEARCH_API_KEY','GRID_MODEL_API_KEY'])delete env[k];
      const flags=process.platform==='linux'?['--ozone-platform=headless','--disable-gpu']:[];
      const r=require('node:child_process').spawnSync(require('electron'),[...flags,__filename],{env,stdio:'inherit',timeout:32000});
      if(r.error)throw r.error;
      if(phase==='close')assert.equal(r.signal,'SIGKILL',phase);
      else assert.equal(r.status,0,phase);
    }
    console.log('PASS five independent Electron processes: exact-draft acknowledgement, close/force-exit/reopen, corrupt recovery, favorite removal and persistence');
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
}else{
  const {app,BrowserWindow,ipcMain,dialog,session,clipboard}=require('electron');
  const phase=process.env.GRID_CLOSE_PHASE,profile=process.env.GRID_CLOSE_PROFILE;
  app.setPath('userData',profile);app.setPath('sessionData',profile);
  const stateDir=path.join(profile,'search-branches-preview');
  fs.mkdirSync(stateDir,{recursive:true});
  const file=path.join(stateDir,'explore-sample-workspace.json');
  const favoriteFile=path.join(stateDir,'explore-sample-favorites.json');
  if(phase==='corrupt')fs.writeFileSync(file,malformed);
  if(phase==='bookmarks')fs.writeFileSync(favoriteFile,JSON.stringify({saved:[],pages:[[dead,'打不开的网页'],[other,'保留的网页']]}));
  let gate,blockOld=false,failDraft=false,failFavorite=false,refused=0,writes=0,dispatched=0,opened=0,loads=0,closePrompt=null,copied;
  const h=ipcMain.handle.bind(ipcMain);
  ipcMain.handle=(channel,fn)=>h(channel,async(event,...args)=>{
    if(channel==='explore:workspace-save'){
      writes++;
      const draft=args[0].closed?.[0]?.draft??args[0].tabs.find(t=>t.id===args[0].active)?.draft;
      if(blockOld&&draft==='先前在写的草稿'){blockOld=false;await new Promise(r=>gate=r);}
      if(failDraft&&draft===latest){refused++;throw Error('fixture rejected only newer draft');}
    }
    if(channel==='explore:favorites-save'&&failFavorite)throw Error('fixture favorites failure');
    if(channel==='explore:search'||channel==='explore:organize')dispatched++;
    if(channel==='explore:open')opened++;
    if(channel==='explore:workspace-copy-draft')copied=args[0];
    return fn(event,...args);
  });
  const draftExport=path.join(profile,'exported-drafts.md');
  dialog.showSaveDialog=async()=>({canceled:false,filePath:draftExport});
  // The app calls the real close handler; keep the choice deterministic in headless and never discard.
  dialog.showMessageBox=async(_window,options)=>{closePrompt=options;return {response:0,checkboxChecked:false};};
  require('../dist/explore/main.js');
  const sleep=ms=>new Promise(r=>setTimeout(r,ms));
  async function until(fn,label){for(let i=0;i<180;i++){const v=await fn();if(v)return v;await sleep(35);}throw Error('Timeout: '+label);}
  app.whenReady().then(async()=>{
    session.fromPartition('persist:grid-search-branches').protocol.handle('https',()=>{
      loads++;return new Response('Unavailable',{status:404});
    });
    const win=await until(()=>BrowserWindow.getAllWindows()[0],'window');
    const run=js=>win.webContents.executeJavaScript(js);
    const click=id=>run(`document.getElementById(${JSON.stringify(id)}).click();true`);
    const press=selector=>run(`document.querySelector(${JSON.stringify(selector)}).click();true`);
    const input=(value,submit=false)=>run(`(()=>{const f=document.querySelector('#query');f.value=${JSON.stringify(value)};f.dispatchEvent(new Event('input'));if(${submit})f.form.requestSubmit();return true;})()`);
    const visible=id=>run(`!document.getElementById(${JSON.stringify(id)}).hidden`);
    const tabs=()=>run('document.querySelectorAll("#tabs .tab-item").length');
    const query=()=>run('document.getElementById("query").value');
    const get=()=>JSON.parse(fs.readFileSync(file,'utf8'));
    await until(()=>run('!document.getElementById("query").disabled'),'initialized');
    if(phase==='close'){
      await input('保留的标签');assert.equal(await run('window.gridFlushWorkspace()'),true);
      await click('add');await input(root,true);
      await until(()=>run('document.querySelectorAll("#sources li").length===4'),'initial sources');
      await click('toggle');await click('dir-0');
      await until(()=>run('document.querySelectorAll("#sources li").length===2'),'first branch');
      await click('up');
      await click('toggle');await click('dir-1');
      await until(()=>run('document.querySelector("#sources").textContent.includes("Online Backup")'),'second branch');
      await click('up');
      assert.equal(await run('window.gridFlushWorkspace()'),true);
      const originalCalls=dispatched;
      blockOld=true;await input('先前在写的草稿');
      await until(()=>gate,'pending previous revision');
      await input(latest);failDraft=true;
      await press('.tab-item.selected .tab-close');
      await press('.tab-item.selected .tab-close');
      assert.equal(await tabs(),2);assert.equal(await query(),latest);
      gate();
      await until(async()=>refused>0&&await visible('workspace-recovery'),'new revision failure shown');
      assert.equal(await tabs(),2);assert.equal(await query(),latest);
      assert.equal(get().tabs.find(t=>t.id===get().active).draft,'先前在写的草稿');
      assert.equal(get().closed,undefined);
      failDraft=false;
      await click('workspace-retry');await until(async()=>await tabs()===1,'exact revision acknowledged and target removed');
      assert.equal(get().closed[0].draft,latest);
      assert.equal(get().closed.length,1);
      assert.equal(get().closed[0].rounds.length,3);
      assert.equal(await query(),'保留的标签');
      assert.equal(dispatched,originalCalls);assert.equal(opened,0);assert.equal(loads,0);
      process.kill(process.pid,'SIGKILL');
    }else if(phase==='reopen'){
      assert.equal(await tabs(),1);assert.equal(await query(),'保留的标签');
      await click('history');await press('#closed-list .entry');
      await until(async()=>await tabs()===2&&await query()===latest,'closed draft recovered');
      assert.equal(get().closed,undefined);assert.equal(dispatched,0);assert.equal(opened,0);
      assert.equal(await run('document.querySelectorAll("#sources li").length'),4);
      await click('toggle');
      assert.equal(await run('document.querySelectorAll("#visited button").length'),2);
      assert.equal(loads,0);
      // Normal closing while a newer draft is being rejected must not use a prior acknowledgement.
      await input('窗口关闭前已有保存');assert.equal(await run('window.gridFlushWorkspace()'),true);
      failDraft=true;await input(latest);
      win.close();
      await until(async()=>closePrompt&&!(await run('document.body.inert')),'cancel failed window close');
      assert.equal(await query(),latest);assert.equal(get().tabs.find(t=>t.id===get().active).draft,'窗口关闭前已有保存');
      assert.equal(closePrompt.defaultId,0);
      failDraft=false;assert.equal(await run('window.gridFlushWorkspace()'),true);
      assert.equal(get().tabs.find(t=>t.id===get().active).draft,latest);
      win.close();
    }else if(phase==='corrupt'){
      assert.equal(await run('window.gridFlushWorkspace()'),true,'clean fallback has no new data at risk');
      await input('原文件坏了，但这句不能丢');
      assert.equal(await run('window.gridFlushWorkspace()'),false);
      win.close();
      await until(async()=>closePrompt&&!(await run('document.body.inert')),'cancel blocked close');
      assert.equal(await query(),'原文件坏了，但这句不能丢');
      await click('workspace-copy');
      await until(()=>copied,'copy current draft');
      assert.match(copied,/原文件坏了，但这句不能丢/);
      assert.equal(await clipboard.readText(),copied);
      await click('add');await input('第二个未保存草稿');
      await click('workspace-export-drafts');
      await until(()=>run('document.getElementById("workspace-inline-status").textContent.includes("已导出探索草稿")'),'export acknowledged');
      const exported=fs.readFileSync(draftExport,'utf8');
      assert.match(exported,/原文件坏了，但这句不能丢/);
      assert.match(exported,/第二个未保存草稿/);
      await click('workspace-export-drafts');
      await until(()=>run('document.getElementById("workspace-inline-status").textContent.includes("导出失败")'),'refuse overwrite');
      assert.equal(fs.readFileSync(draftExport,'utf8'),exported);
      assert.equal(writes,0);assert.equal(fs.readFileSync(file,'utf8'),malformed);
      assert.equal(dispatched,0);assert.equal(opened,0);assert.equal(loads,0);
      app.exit(0);
    }else if(phase==='bookmarks'){
      await click('favorites');await press('#saved-list .entry');
      await until(()=>visible('pageerror'),'fixture URL fails');
      assert.equal(await run('document.getElementById("save-page").disabled'),true);
      const originalOpens=opened,originalLoads=loads;
      await click('favorites');failFavorite=true;
      await press('#saved-list .record-action');
      await until(()=>run('document.getElementById("favorite-status").textContent.includes("未能保存")'),'remove error');
      assert.equal(await run('document.querySelectorAll("#saved-list .record-row").length'),2);
      assert.equal(JSON.parse(fs.readFileSync(favoriteFile,'utf8')).pages.length,2);
      failFavorite=false;await press('#saved-list .record-action');
      await until(()=>run('document.querySelectorAll("#saved-list .record-row").length===1'),'remove just dead bookmark');
      assert.deepEqual(JSON.parse(fs.readFileSync(favoriteFile,'utf8')).pages,[[other,'保留的网页']]);
      assert.equal(opened,originalOpens);assert.equal(loads,originalLoads);
      win.close();
    }else{
      await click('favorites');
      assert.equal(await run('document.querySelector("#saved-list").textContent.includes("打不开的网页")'),false);
      assert.equal(await run('document.querySelector("#saved-list").textContent.includes("保留的网页")'),true);
      assert.equal(opened,0);assert.equal(loads,0);
      win.close();
    }
  }).catch(e=>{console.error(e);app.exit(1);});
  setTimeout(()=>{console.error('close fixture timed out: '+phase);app.exit(1);},27500).unref();
}
