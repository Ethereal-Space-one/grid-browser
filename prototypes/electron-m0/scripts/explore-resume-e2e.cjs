const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
if(!process.versions.electron){
  const profile=fs.mkdtempSync(path.join(os.tmpdir(),'grid-resume-'));
  try{
    const electron=require('electron');
    const flags=process.platform==='linux'?['--ozone-platform=headless','--ozone-override-screen-size=1600,1050','--disable-gpu']:[];
    for(const phase of ['create','read','clean']){
      const env={...process.env,GRID_EXPLORE_SAMPLE:'1',GRID_RESUME_PHASE:phase,GRID_RESUME_PROFILE:profile};
      delete env.GRID_SEARCH_API_KEY;delete env.GRID_MODEL_API_KEY;
      const r=require('node:child_process').spawnSync(electron,[...flags,__filename],{env,stdio:'inherit',timeout:38000});
      if(r.error)throw r.error;
      assert.equal(r.status,0,phase+' process exit');
    }
  }finally{fs.rmSync(profile,{recursive:true,force:true});}
}else{
  const {app,BrowserWindow,ipcMain,session}=require('electron');
  const profile=process.env.GRID_RESUME_PROFILE;
  app.setPath('userData',profile);
  // Explicitly model an existing default Chromium path separately from the later Explore override.
  app.setPath('sessionData',profile);
  const calls=[],handle=ipcMain.handle.bind(ipcMain);
  let failSave=false;
  ipcMain.handle=(channel,fn)=>handle(channel,(event,...args)=>{
    if(['explore:search','explore:organize','explore:open'].includes(channel))calls.push([channel,args[1]||args[0]]);
    if(channel==='explore:workspace-save'&&failSave)throw Error('synthetic write failure');
    if(channel==='explore:search'&&args[1]==='尚未完成')return new Promise(()=>{});
    return fn(event,...args);
  });
  const root='SQLite 和 PostgreSQL 有什么不同？';
  const draft='明天看整理结果：未提交';
  const sleep=ms=>new Promise(r=>setTimeout(r,ms));
  async function until(fn,label){for(let i=0;i<140;i++){const v=await fn();if(v)return v;await sleep(45);}throw Error('Timeout: '+label);}
  require('../dist/explore/main.js');
  app.whenReady().then(async()=>{
    assert.equal(app.getPath('userData'),path.join(profile,'search-branches-preview'));
    assert.equal(app.getPath('sessionData'),app.getPath('userData'));
    let sites=0;
    session.fromPartition('persist:grid-search-branches').protocol.handle('https',()=>{sites++;return Response.error();});
    const win=await until(()=>BrowserWindow.getAllWindows()[0],'window');
    const run=s=>win.webContents.executeJavaScript(s);
    const click=id=>run(`document.getElementById(${JSON.stringify(id)}).click();true`);
    const input=(q,submit=true)=>run(`(()=>{const f=document.querySelector('#query');f.value=${JSON.stringify(q)};f.dispatchEvent(new Event('input'));if(${submit})f.form.requestSubmit();return true;})()`);
    const ready=()=>run('!document.querySelector("#query").disabled');
    const sources=()=>run('[...document.querySelectorAll("#sources li")].map(li=>[li.querySelector("button").textContent,li.querySelector("button").title,li.querySelector(".snippet").textContent])');
    const drafts=()=>run('document.querySelector("#query").value');
    const tab=i=>run(`document.querySelectorAll('.tab-title')[${i}].click();true`);
    const choice=i=>run(`document.querySelectorAll('#visited button')[${i}].click();true`);
    const file=path.join(app.getPath('userData'),'explore-sample-workspace.json');
    await until(ready,'initialization');
    if(process.env.GRID_RESUME_PHASE==='create'){
      await input(root);await until(()=>run('!!document.getElementById("dir-1")'),'root suggestions');
      await click('toggle');await click('dir-0');
      await until(async()=>(await sources()).length===2,'first branch');
      await click('up');await click('toggle');await click('dir-1');
      await until(async()=>(await sources())[0]?.[0].includes('Online Backup'),'second branch');
      await click('up');await click('favorites');await click('save');
      await until(()=>run('document.querySelector("#favorite-status").textContent==="收藏已更新"'),'favorite saved');
      await input(draft,false);
      assert.equal(await run('window.gridFlushWorkspace()'),true);
      const good=fs.readFileSync(file,'utf8');
      failSave=true;await input('磁盘失败时的临时草稿',false);
      assert.equal(await run('window.gridFlushWorkspace()'),false);
      assert.equal(fs.readFileSync(file,'utf8'),good);
      failSave=false;await input(draft,false);
      await click('add');
      await input('尚未完成');
      await until(()=>calls.filter(x=>x[0]==='explore:search').length===4,'interrupted search dispatched');
      await tab(0);
      // Normal window close must flush the state even if the debounce has not fired.
      win.close();
    }else if(process.env.GRID_RESUME_PHASE==='read'){
      assert.equal(await drafts(),draft);
      assert.equal((await sources()).length,4);
      assert.match(await run('document.querySelector("#count").textContent'),/未刷新/);
      await click('toggle');await choice(0);
      assert.deepEqual((await sources())[0],['SQLite · When To Use SQLite','https://sqlite.org/whentouse.html','示例摘录：SQLite 同一时刻只允许一个写入者；读和写的限制与部署方式有关。']);
      await click('up');await click('toggle');await choice(1);
      assert.match((await sources())[0][0],/Online Backup/);
      await tab(1);
      assert.match(await run('document.querySelector("#count").textContent'),/上次检索尚未完成/);
      assert.equal(await run('document.querySelector("#retry").hidden'),false);
      // Simulate settings-only save with existing Search; must not reissue the interrupted query.
      await click('settings');await click('connection');
      await run('document.querySelector("#search-key").value="fake-search-test-key";document.querySelector("#model-key").value="fake-model-test-key";document.querySelector("#config").requestSubmit();true');
      await until(()=>run('!document.querySelector("#dialog").open'),'settings saved');
      await sleep(220);
      assert.deepEqual(calls,[]);assert.equal(sites,0);
      await click('add');
      await run(`(()=>{const f=document.querySelector("#query");f.value="输入法测试";f.dispatchEvent(new CompositionEvent("compositionstart"));f.form.requestSubmit();f.dispatchEvent(new CompositionEvent("compositionend"));return true;})()`);
      await sleep(220);
      assert.deepEqual(calls,[],'IME composition must not dispatch query');
      await click('settings');await click('reset-workspace');await click('reset-cancel');
      assert(fs.existsSync(file));
      await click('settings');await click('reset-workspace');await click('reset-submit');
      await until(()=>run('!document.querySelector("#reset-confirm").open&&document.querySelectorAll(".tab-title").length===1'),'reset');
      assert(!fs.existsSync(file));
      await click('favorites');assert.match(await run('document.querySelector("#saved-list").textContent'),/SQLite/);
      win.close();
    }else{
      assert.equal((await sources()).length,0);assert.equal(await drafts(),'');
      assert(!fs.existsSync(file));assert.deepEqual(calls,[]);win.close();
    }
    console.log('PASS Explore resume '+process.env.GRID_RESUME_PHASE);
  }).catch(error=>{console.error(error);app.exit(1);});
  setTimeout(()=>app.exit(1),32000).unref();
}
