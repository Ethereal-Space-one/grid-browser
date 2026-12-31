const assert=require('node:assert/strict');
const {app,BrowserWindow,webContents,session,ipcMain}=require('electron');
const fs=require('node:fs'),path=require('node:path');
const temp=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'grid-explore-e2e-'));
app.setPath('userData',temp);
process.env.GRID_EXPLORE_SAMPLE=process.env.GRID_NO_KEYS?'0':'1';
delete process.env.GRID_SEARCH_API_KEY;delete process.env.GRID_MODEL_API_KEY;
const calls=[], pending=[];
const handle=ipcMain.handle.bind(ipcMain);
ipcMain.handle=(channel,fn)=>handle(channel,async(event,...args)=>{
  if(channel==='explore:search')calls.push(args[1]);
  const result=await fn(event,...args);
  if(channel==='explore:organize'&&!process.env.GRID_NO_KEYS){
    await new Promise(resolve=>pending.push({q:args[2],resolve}));
    if(args[2].includes('并发'))return [{label:'仅旧分支',query:'不可覆盖当前分支',sourceIds:[1]}];
  }
  return result;
});
require('../dist/explore/main.js');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,label){
  for(let i=0;i<110;i++){try{const v=await fn();if(v)return v;}catch{}await sleep(52);}
  throw new Error('Timed out: '+label);
}
app.whenReady().then(async()=>{
  const fixtureURL='https://sqlite.org/whentouse.html';
  const part=session.fromPartition('persist:grid-search-branches');
  part.protocol.handle('https',req=>req.url===fixtureURL?new Response('<title>Original document fixture</title><h1>Original document fixture</h1>',{headers:{'Content-Type':'text/html'}}):Response.error());
  const win=await until(()=>BrowserWindow.getAllWindows()[0],'window');
  const rendererErrors=[];
  win.webContents.on('console-message',d=>{if(d.level==='error')rendererErrors.push(d.message);});
  const run=s=>win.webContents.executeJavaScript(s);
  const click=id=>run('document.getElementById('+JSON.stringify(id)+').click();true');
  // executeJavaScript shares a global environment; expression wrapper avoids redeclaring const el.
  const input=(id,v,form)=>run(`(()=>{const el=document.getElementById(${JSON.stringify(id)});el.value=${JSON.stringify(v)};el.dispatchEvent(new Event("input"));${form?'document.getElementById('+JSON.stringify(form)+').requestSubmit();':''}return true;})()`);
  const size=n=>run('document.querySelectorAll("#sources li").length==='+n);
  const getQuery=()=>run('document.getElementById("query").value');
  const tab=i=>run(`document.querySelectorAll(".tab-title")[${i}].click();true`);
  const waitSources=(n,label)=>until(()=>size(n),label);
  await until(()=>run('document.activeElement.id==="query" && document.getElementById("stage").inert && !document.getElementById("chrome").inert'),'empty tab and input focus');
  if(process.env.GRID_NO_KEYS){
    await input('query',fixtureURL,'command');
    await until(()=>webContents.getAllWebContents().some(w=>w.getTitle()==='Original document fixture'),'no-key original');
    await click('webback');
    await until(()=>run('!document.body.classList.contains("viewing")'),'return to empty tab');
    await input('query','测试检索','command');
    await until(()=>run('document.querySelector("dialog").open && document.querySelector("#count").textContent.includes("Search API")'),'missing search setup');
    assert.deepEqual(calls,[]);
    console.log('PASS no-key native URL + missing key recovery');app.exit(0);return;
  }
  const root='SQLite 和 PostgreSQL 有什么不同？';
  await input('query',root,'command');
  await until(async()=>await size(4)&&pending.length===1,'root sources before model');
  await sleep(370);
  assert(await run('document.querySelector("#chrome").getBoundingClientRect().bottom < document.querySelector("#command").getBoundingClientRect().top && document.querySelector("#command").getBoundingClientRect().bottom < document.querySelector("#title").getBoundingClientRect().top'));
  assert.equal(await run('document.querySelectorAll("#directions .choice").length'),0);
  await run('window.firstCard=document.getElementById("source-0");firstCard.focus();true');
  await click('source-0');
  await until(()=>webContents.getAllWebContents().some(w=>w.getTitle()==='Original document fixture'),'native original');
  const rect=win.contentView.children.find(v=>v.webContents?.getTitle()==='Original document fixture')?.getBounds();
  assert.equal(rect?.y,120,'native page starts below chrome and reader toolbar');
  pending.shift().resolve();
  await until(()=>run('!!document.getElementById("dir-1")'),'model returned while reading');
  await click('webback');
  await until(()=>run('document.activeElement===firstCard&&!document.body.classList.contains("viewing")'),'same native source and focus');
  await win.setContentSize(950,540);
  await until(()=>run('innerHeight===540'),'short reader test layout');
  const previousY=await run('window.scrollTo(0,125);window.scrollY');
  assert(previousY>0,'scroll restoration test uses nonzero scroll');
  await click('source-1');
  await until(()=>run('!document.getElementById("pageerror").hidden'),'network failure shows original-page recovery');
  await click('webback');
  await until(()=>run('document.activeElement.id==="source-1"'),'failed original returns to same link');
  assert.equal(await run('window.scrollY'),previousY,'reader return restores actual vertical position');
  await click('toggle');
  await run('document.querySelector(".direction-references button").click();true');
  assert.equal(await run('document.activeElement.id'),'source-0','direction citation locates the matching source');
  assert.deepEqual(calls,[root],'viewing a citation does not issue a search');
  await click('edit-0');
  assert.match(await run('document.getElementById("edit-term").value'),/并发/);
  await click('cancel');
  assert.deepEqual(calls,[root]);
  await click('dir-0');
  await until(async()=>await size(2)&&pending.length===1,'one-click branch');
  assert.deepEqual(calls,[root,'SQLite PostgreSQL 并发写入 官方文档']);
  // The composer shows the current child, even while its model request is
  // pending. An unchanged Enter must neither create a tab nor search again.
  const child=await getQuery();
  await run('document.getElementById("query").focus();true');
  await input('query',child,'command');
  await until(()=>run('document.activeElement.id==="title"'),'same child remains focused');
  assert.equal(await run('document.querySelectorAll(".tab-item").length'),1);
  assert.equal(await getQuery(),child);
  assert.deepEqual(calls,[root,child]);
  assert.equal(pending.length,1,'unchanged Enter does not restart organization');
  await click('add');
  await until(()=>run('document.getElementById("stage").inert&&document.activeElement.id==="query"'),'new tab starts blank');
  await input('query','PostgreSQL 备份 手册','command');
  await until(async()=>await size(2)&&pending.length===2,'second tab independent query');
  pending.shift().resolve();pending.shift().resolve();
  await until(()=>run('document.getElementById("direction-status").textContent.includes("没有找到有明确依据")'),'second tab model state ready');
  assert.equal(await getQuery(),'PostgreSQL 备份 手册');
  assert.equal(await run('document.querySelectorAll("#directions .choice").length'),0);
  await tab(0);
  await until(async()=>await size(2)&&(await getQuery()).includes('并发'),'first tab returns to its own branch');
  assert.match(await run('document.querySelector("#dir-0").textContent'),/仅旧分支/);
  await click('up');await waitSources(4,'first tab parent');
  await click('toggle');await click('edit-1');
  await input('edit-term','SQLite 备份恢复 官方手册','edit-form');
  await waitSources(2,'edited sibling branch');
  assert.equal(calls.at(-1),'SQLite 备份恢复 官方手册');
  await click('toggle');await click('manual');
  await input('edit-term','模拟搜索失败','edit-form');
  await until(()=>run('document.getElementById("count").textContent.includes("暂不可用")'),'failed child recovers');
  await click('up');await waitSources(2,'prior branch retained');await click('up');await waitSources(4,'root retained');
  await click('toggle');
  assert.equal(await run('document.querySelectorAll("#visited button").length'),2);
  await click('toggle');
  await click('favorites');await click('save');
  await until(()=>run('document.querySelector("#favorite-status").textContent==="收藏已更新"'),'favorite saved');
  assert(await run('document.querySelector("#favorites").classList.contains("saved")'));
  await click('settings');await click('reduce');
  assert(await run('document.documentElement.classList.contains("reduce-motion")'));
  await run('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape"}));true');
  if(process.env.GRID_SCREENSHOT){
    await win.setContentSize(1250,830);
    await sleep(350);await win.capturePage();await sleep(120);
    fs.writeFileSync(process.env.GRID_SCREENSHOT,(await win.capturePage()).toPNG());
  }
  await win.setContentSize(540,650);await until(()=>run('innerWidth===540'),'narrow desktop');
  assert.equal(await run('document.documentElement.scrollWidth'),await run('document.documentElement.clientWidth'));
  assert(await run('document.querySelector("#settings").getBoundingClientRect().right<innerWidth'));
  await new Promise(resolve=>{win.webContents.once('did-finish-load',resolve);win.webContents.reload();});
  await until(()=>run('document.activeElement.id==="query" && document.documentElement.classList.contains("reduce-motion")'),'pref survives renderer reload');
  await click('favorites');
  assert(await run('document.querySelector("#saved-list .menu-row")?.textContent.includes("有什么不同")'));
  assert.deepEqual(rendererErrors.filter(s=>/Content Security Policy|Uncaught/.test(s)),[]);
  console.log('PASS Electron: composer, native page and focus, exact branch/action, async tab isolation, failure return, favorites/settings reload, narrow fit');app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});
setTimeout(()=>{console.error('timeout');app.exit(1);},23000).unref();
