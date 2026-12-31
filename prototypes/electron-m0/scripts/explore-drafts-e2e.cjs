'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const parent='SQLite 和 PostgreSQL 有什么不同？',child='SQLite 备份文档';
const parentTop='父层独立输入',childTop='子层独立输入',parentBranch='父层铅笔未发送',childBranch='子层手写未发送';
const favorite='PostgreSQL 备份';
const savedPage='https://sqlite.org/grid-visit-delay-fixture',savedTitle='Saved page selection fixture';
const parentManual='父层手写未发送',secondPencil='第二方向未发送';
if(!process.versions.electron){
  const profile=fs.mkdtempSync(path.join(os.tmpdir(),'grid-draft-test-'));
  try{
    for(const phase of ['write','restore','verify-cancel','late-select']){
      const flags=process.platform==='linux'?['--ozone-platform=headless','--disable-gpu']:[];
      const env={...process.env,GRID_EXPLORE_SAMPLE:'1',GRID_DRAFT_PROFILE:phase==='late-select'?path.join(profile,'late'):profile,GRID_DRAFT_PHASE:phase};
      for(const k of ['GRID_SEARCH_API_KEY','GRID_MODEL_API_KEY'])delete env[k];
      const result=require('node:child_process').spawnSync(require('electron'),[...flags,__filename],{env,stdio:'inherit',timeout:32000});
      if(result.error)throw result.error;
      assert.equal(result.status,0,phase);
    }
    console.log('PASS separate round drafts, tab switch/close/restore/relaunch, explicit discard and recovery copy; no restore requests or stale webpage visits');
  }finally{fs.rmSync(profile,{recursive:true,force:true});}
}else{
  const {app,BrowserWindow,ipcMain,session}=require('electron');
  const profile=process.env.GRID_DRAFT_PROFILE,phase=process.env.GRID_DRAFT_PHASE;
  if(phase==='late-select'){
    const state=path.join(profile,'search-branches-preview');fs.mkdirSync(state,{recursive:true});
    fs.writeFileSync(path.join(state,'explore-sample-favorites.json'),JSON.stringify({saved:[favorite],pages:[[savedPage,savedTitle]]}));
  }
  app.setPath('userData',profile);app.setPath('sessionData',profile);
  let sent=0,organized=0,opened=0,selected=0,loaded=0,failSave=false,copied,blockSelect=false,releaseSelection;
  const handle=ipcMain.handle.bind(ipcMain);
  ipcMain.handle=(channel,fn)=>handle(channel,async(event,...args)=>{
    if(channel==='explore:search')sent++;
    if(channel==='explore:organize')organized++;
    if(channel==='explore:open')opened++;
    if(channel==='explore:workspace-save'&&failSave)throw Error('synthetic storage error');
    if(channel==='explore:workspace-copy-draft')copied=args[0];
    if(channel==='explore:reader-select'&&blockSelect){
      blockSelect=false;await new Promise(resolve=>{releaseSelection=resolve;});
    }
    const result=await fn(event,...args);
    if(channel==='explore:reader-select')selected++;
    return result;
  });
  require('../dist/explore/main.js');
  const sleep=ms=>new Promise(r=>setTimeout(r,ms));
  async function until(fn,label){for(let i=0;i<150;i++){const v=await fn();if(v)return v;await sleep(35);}throw Error('Timeout: '+label);}
  app.whenReady().then(async()=>{
    if(phase==='late-select')session.fromPartition('persist:grid-search-branches').protocol.handle('https',req=>{
      if(req.url!==savedPage)return Response.error();
      loaded++;return new Response('<title>'+savedTitle+'</title><h1>'+savedTitle+'</h1>',{headers:{'Content-Type':'text/html'}});
    });
    const win=await until(()=>BrowserWindow.getAllWindows()[0],'window');
    const run=js=>win.webContents.executeJavaScript(js);
    const click=selector=>run(`document.querySelector(${JSON.stringify(selector)}).click();true`);
    const text=(selector,value,submit=false)=>run(`(()=>{
      const f=document.querySelector(${JSON.stringify(selector)});f.value=${JSON.stringify(value)};
      f.dispatchEvent(new Event('input'));if(${submit})f.form.requestSubmit();return true;
    })()`);
    const value=selector=>run(`document.querySelector(${JSON.stringify(selector)}).value`);
    const flush=()=>run('window.gridFlushWorkspace()');
    const count=()=>run('document.querySelectorAll(".tab-item").length');
    const store=()=>JSON.parse(fs.readFileSync(path.join(profile,'search-branches-preview','explore-sample-workspace.json'),'utf8'));
    await until(()=>run('!document.querySelector("#query").disabled'),'initialized');
    if(phase==='write'){
      await text('#query',parent,true);
      await until(()=>run('!!document.querySelector("#edit-0")'),'candidate directions');
      await click('#toggle');await click('#manual');await text('#edit-term',child,true);
      await until(()=>run('document.querySelector("#sources").textContent.includes("Online Backup")'),'child results');
      await text('#query',childTop);await click('#toggle');await click('#manual');await text('#edit-term',childBranch);
      await click('#up');await text('#query',parentTop);await click('#toggle');await click('#manual');await text('#edit-term',parentManual);
      const escape=()=>run('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape"}));true');
      await escape();await click('#edit-0');
      assert.equal(await value('#edit-term'),'SQLite PostgreSQL 并发写入 官方文档');
      await text('#edit-term',parentBranch);await escape();await click('#edit-1');
      assert.equal(await value('#edit-term'),'SQLite PostgreSQL 备份恢复 官方文档');
      await text('#edit-term',secondPencil);
      assert.equal(await flush(),true);
      assert.equal(store().version,4);
      const rows=store().tabs[0].rounds;
      assert.equal(rows.find(r=>r.query===child).topDraft,childTop);
      assert.equal(rows.find(r=>r.query===child).branchDraft,childBranch);
      assert.equal(rows.find(r=>r.query===parent).branchDraft,parentManual);
      assert.deepEqual(rows.find(r=>r.query===parent).directionDrafts,[
        ['SQLite PostgreSQL 并发写入 官方文档',parentBranch],['SQLite PostgreSQL 备份恢复 官方文档',secondPencil],
      ]);
      await click('#add');await text('#query','另一个标签');
      await click('#tabs .tab-item:first-child .tab-title');assert.equal(await value('#query'),parentTop);
      await click('#toggle');await click('#edit-0');assert.equal(await value('#edit-term'),parentBranch);
      await click('#tabs .tab-item:first-child .tab-close');
      await until(async()=>await count()===1,'tab closed and saved');
      assert.equal(store().closed[0].draft,parentTop);
      assert.equal(sent,2);assert.equal(opened,0);
    }else if(phase==='restore'){
      assert.equal(await value('#query'),'另一个标签');
      await click('#history');await click('#closed-list .entry');
      await until(async()=>await count()===2,'closed tab reopen');
      assert.equal(await value('#query'),parentTop);
      await click('#toggle');await click('#edit-0');assert.equal(await value('#edit-term'),parentBranch);
      await click('#cancel');assert.equal(await value('#query'),parentTop);
      await click('#manual');assert.equal(await value('#edit-term'),parentManual);
      await click('#cancel');await click('#edit-1');assert.equal(await value('#edit-term'),secondPencil);
      await run('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape"}));true');
      await click('#visited button');assert.equal(await value('#query'),childTop);
      await click('#toggle');await click('#manual');assert.equal(await value('#edit-term'),childBranch);
      assert.equal(await flush(),true);
      failSave=true;await text('#edit-term','保存失败时的分支草稿');
      assert.equal(await flush(),false);
      await click('#workspace-copy-branch');await until(()=>copied,'recovery copy');
      assert.equal(copied,'保存失败时的分支草稿');
      assert.equal(await value('#query'),childTop);
      failSave=false;await text('#edit-term',childBranch);assert.equal(await flush(),true);
      assert.equal(sent,0);assert.equal(organized,0);assert.equal(opened,0);
    }else if(phase==='verify-cancel'){
      assert.equal(await value('#query'),childTop);
      await click('#toggle');await click('#manual');assert.equal(await value('#edit-term'),childBranch);
      assert.equal(await run('document.querySelector("#title").textContent'),child);
      await click('#up');assert.equal(await value('#query'),parentTop);
      assert.equal(await run('document.querySelector("#title").textContent'),parent);
      await click('#toggle');await click('#edit-0');assert.equal(await value('#edit-term'),'SQLite PostgreSQL 并发写入 官方文档');
      assert.equal(sent,0);assert.equal(organized,0);assert.equal(opened,0);
    }else{
      await text('#query',parent,true);
      await until(()=>run('document.querySelectorAll("#sources li").length===4'),'parent results');
      blockSelect=true;await text('#query',child,true);
      await until(()=>releaseSelection,'delayed reader selection');
      assert.equal(await count(),2);
      await text('#query','切换等待中输入的新草稿');
      releaseSelection();
      await until(()=>run('document.querySelector("#sources").textContent.includes("Online Backup")'),'child search already started');
      assert.equal(await value('#query'),'切换等待中输入的新草稿');
      assert.equal(await flush(),true);
      assert.equal(store().tabs.find(t=>t.id===store().active).draft,'切换等待中输入的新草稿');
      assert.equal(sent,2);assert.equal(opened,0);
      releaseSelection=undefined;blockSelect=true;
      await click('#favorites');await click('#saved-list .entry');
      await until(()=>releaseSelection,'delayed favorite reader selection');
      assert.equal(await count(),3);
      await text('#query','打开收藏后继续写的新草稿');
      releaseSelection();
      await until(()=>sent===3,'favorite search already started');
      assert.equal(await value('#query'),'打开收藏后继续写的新草稿');
      assert.equal(await flush(),true);
      assert.equal(store().tabs.find(t=>t.id===store().active).draft,'打开收藏后继续写的新草稿');
      assert.equal(opened,0);

      // Positive control: a normal saved-webpage visit still opens the real fixture reader.
      await click('#favorites');await click('#saved-list .record-row:last-child .entry');
      await until(async()=>loaded===1&&await run('document.body.classList.contains("viewing")&&document.querySelector("#reader-state").textContent===""'),'normal saved page ready');
      assert.equal(opened,1);
      await click('#webback');await until(()=>run('!document.body.classList.contains("viewing")'),'return from saved page');
      // Both favorite and history webpage entries must yield to a newer explicit
      // search in their new tab, even if the native reader-select reply arrives late.
      for(const entry of ['favorite','history']){
        releaseSelection=undefined;blockSelect=true;
        const beforeSelected=selected,beforeSent=sent;
        await click(entry==='favorite'?'#favorites':'#history');
        if(entry==='favorite')await click('#saved-list .record-row:last-child .entry');
        else{
          // The preceding search is now the latest history item; select the page by kind and title.
          const index=await run(`[...document.querySelectorAll('#history-list .entry')].findIndex(b=>b.querySelector('small').textContent==='网页'&&b.querySelector('span').textContent===${JSON.stringify(savedTitle)})`);
          assert.ok(index>=0,'saved webpage is still in this session history');
          await run(`document.querySelectorAll('#history-list .entry')[${index}].click();true`);
        }
        await until(()=>releaseSelection,'delayed '+entry+' reader selection');
        const nextQuery='新的明确检索 '+entry;
        await text('#query',nextQuery,true);
        await until(async()=>sent===beforeSent+1&&await run('!document.querySelector("#refresh-search").hidden&&document.querySelectorAll("#sources li").length===4'),'new search before delayed '+entry+' selection');
        releaseSelection();await until(()=>selected>beforeSelected,'reader selection completed');
        assert.equal(await flush(),true);await sleep(150);
        assert.equal(opened,1,'stale saved/visited page must not hide newer results');
        assert.equal(loaded,1);
        assert.equal(await run('document.body.classList.contains("viewing")'),false);
        assert.equal(await run('document.querySelector("#title").textContent'),nextQuery);
        assert.equal(store().tabs.find(t=>t.id===store().active).draft,nextQuery);
      }
    }
    win.close();
  }).catch(error=>{console.error(error);app.exit(1);});
  setTimeout(()=>{console.error('draft fixture timed out: '+phase);app.exit(1);},27500).unref();
}
