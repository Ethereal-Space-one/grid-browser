'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
if(!process.versions.electron){
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'grid-refresh-fixture-'));
  try{
    const env={...process.env,GRID_EXPLORE_SAMPLE:'1',GRID_REFRESH_PROFILE:base};
    delete env.GRID_SEARCH_API_KEY;delete env.GRID_MODEL_API_KEY;
    const flags=process.platform==='linux'?['--ozone-platform=headless','--disable-gpu']:[];
    const result=require('node:child_process').spawnSync(require('electron'),[...flags,__filename],{env,stdio:'inherit',timeout:32000});
    if(result.error)throw result.error;assert.equal(result.status,0);
    assert.equal(fs.readFileSync(path.join(base,'assertions-passed'),'utf8'),'ok');
  }finally{fs.rmSync(base,{recursive:true,force:true});}
}else{
  const {app,BrowserWindow,ipcMain}=require('electron');
  const profile=process.env.GRID_REFRESH_PROFILE;
  app.setPath('userData',profile);app.setPath('sessionData',profile);
  let searched=0,organized=0,opened=0;
  const handle=ipcMain.handle.bind(ipcMain);
  ipcMain.handle=(channel,fn)=>handle(channel,async(event,...args)=>{
    if(channel==='explore:search'){
      if(++searched===2)throw Error('fixture: refresh failed');
      const rows=await fn(event,...args);
      return searched===3?[...rows].reverse():rows;
    }
    if(channel==='explore:organize'){
      organized++;
      const rows=await fn(event,...args);
      return searched===3?rows.map(d=>({...d,sourceIds:d.sourceIds.map(i=>args[3].length+1-i)})):rows;
    }
    if(channel==='explore:open')opened++;
    return fn(event,...args);
  });
  require('../dist/explore/main.js');
  const sleep=ms=>new Promise(r=>setTimeout(r,ms));
  async function until(fn,label){for(let i=0;i<150;i++){if(await fn())return;await sleep(35);}throw Error('Timeout: '+label);}
  app.whenReady().then(async()=>{
    await until(()=>BrowserWindow.getAllWindows()[0],'window');
    const win=BrowserWindow.getAllWindows()[0],run=js=>win.webContents.executeJavaScript(js);
    const click=id=>run('document.getElementById('+JSON.stringify(id)+').click();true');
    await until(()=>run('!document.getElementById("query").disabled'),'initialized');
    await run('document.getElementById("query").value="SQLite 测试";document.getElementById("command").requestSubmit();true');
    await until(()=>run('!document.getElementById("refresh-search").hidden'),'ready');
    const original=await run('document.getElementById("sources").textContent');assert.ok(original.includes('Online Backup'));
    const cites=()=>run('[...document.querySelectorAll(".direction-references button")].map(b=>b.title)');
    await until(async()=>(await cites()).length===4,'initial direction references');
    const originalCites=await cites();
    assert.match(await run('document.getElementById("count").textContent'),/检索于/);
    await click('refresh-search');
    await until(()=>run('!document.getElementById("retry").hidden'),'refresh failed');
    assert.equal(searched,2);
    await click('up');
    assert.equal(await run('document.getElementById("sources").textContent'),original);
    assert.equal(searched,2);
    await click('refresh-search');
    await until(()=>run('!document.getElementById("refresh-search").hidden'),'refresh succeeded');
    assert.notEqual(await run('document.getElementById("sources").textContent'),original);
    await until(async()=>(await cites()).length===4,'refreshed direction references');
    assert.deepEqual(await cites(),originalCites);
    assert.equal(searched,3);assert.equal(organized,2);assert.equal(opened,0);
    assert.equal(await run('window.gridFlushWorkspace()'),true);
    const state=JSON.parse(fs.readFileSync(path.join(profile,'search-branches-preview','explore-sample-workspace.json'),'utf8'));
    assert.equal(state.version,4);const tab=state.tabs[0], before=tab.rounds.find(r=>r.id===tab.root),after=tab.rounds.find(r=>r.id===tab.current);
    assert.ok(before.searchedAt&&after.searchedAt>=before.searchedAt);
    assert.equal(after.parent,before.id);
    assert.equal(tab.rounds.length,3);
    fs.writeFileSync(path.join(profile,'assertions-passed'),'ok');
    console.log('PASS explicit refresh preserves earlier results, failed refresh is isolated, and timestamps persist');
    win.close();
  }).catch(error=>{console.error(error);app.exit(1);});
  setTimeout(()=>app.exit(1),27500).unref();
}
