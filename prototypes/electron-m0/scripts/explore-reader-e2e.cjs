const assert=require('node:assert/strict');
const {app,BrowserWindow,session,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path');
app.setPath('userData',fs.mkdtempSync(path.join(require('node:os').tmpdir(),'grid-readers-e2e-')));
process.env.GRID_EXPLORE_SAMPLE='1';
delete process.env.GRID_SEARCH_API_KEY;delete process.env.GRID_MODEL_API_KEY;
require('../dist/explore/main.js');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,label){
  for(let i=0;i<110;i++){const v=await fn();if(v)return v;await wait(55);}
  throw new Error('Timed out: '+label);
}
const root='https://sqlite.org/whentouse.html', next='https://sqlite.org/branch-fixture', other='https://sqlite.org/backup.html';
app.whenReady().then(async()=>{
  const s=session.fromPartition('persist:grid-search-branches');
  s.protocol.handle('https',req=>{
    const title=req.url===root?'SQLite · 使用场景':req.url===next?'SQLite · 选择与部署':'SQLite · Backup API';
    if(![root,next,other].includes(req.url))return Response.error();
    return new Response(`<title>${title}</title><body style="min-height:2600px"><h1>${title}</h1><a id="next" href="${next}">Continue to A2</a></body>`,{headers:{'Content-Type':'text/html; charset=utf-8'}});
  });
  const win=await until(()=>BrowserWindow.getAllWindows()[0],'window');
  const run=x=>win.webContents.executeJavaScript(x);
  const click=id=>run(`document.getElementById(${JSON.stringify(id)}).click();true`);
  const input=q=>run(`document.getElementById("query").value=${JSON.stringify(q)};document.getElementById("command").requestSubmit();true`);
  const tab=i=>run(`document.querySelectorAll(".tab-title")[${i}].click();true`);
  const attached=()=>win.contentView.children.find(v=>v.webContents&&v.webContents!==win.webContents)?.webContents;
  const page=title=>until(()=>attached()?.getTitle()===title&&attached(),'attached '+title);
  await until(()=>run('document.activeElement.id==="query"'),'blank tab');
  await input('SQLite 和 PostgreSQL 有什么不同？');
  await until(()=>run('document.querySelectorAll("#sources li").length===4'),'root search');
  await click('source-0');let a=await page('SQLite · 使用场景');
  // Background macOS automation cannot deliver sendInputEvent to an unfocused native window.
  // Dispatch the same link activation with a user gesture so Chromium keeps its previous entry.
  if(process.platform==='darwin'){
    await a.executeJavaScript('document.getElementById("next").click();true',true);
  }else{
    const coords=await a.executeJavaScript('(()=>{const r=document.getElementById("next").getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)};})()');
    a.focus();a.sendInputEvent({...coords,type:'mouseDown',button:'left',clickCount:1});a.sendInputEvent({...coords,type:'mouseUp',button:'left',clickCount:1});
  }
  await page('SQLite · 选择与部署');await until(()=>run('!document.getElementById("prev-web").disabled'),'native back available');
  await click('prev-web');await page('SQLite · 使用场景');
  await until(()=>run('!document.getElementById("next-web").disabled'),'native forward available');
  await click('next-web');await page('SQLite · 选择与部署');
  await a.executeJavaScript('window.scrollTo(0,620);true');
  await until(()=>a.executeJavaScript('scrollY===620'),'native scroll before switch');
  await click('add');
  await until(async()=>!attached()&&await run('document.getElementById("stage").inert && document.activeElement.id==="query"'),'separate blank tab');
  await input(other);const b=await page('SQLite · Backup API');
  assert.notEqual(a.id,b.id);
  await until(()=>run('document.getElementById("prev-web").disabled'),'second tab has no first-tab page history');
  await tab(0);assert.equal((await page('SQLite · 选择与部署')).id,a.id);
  assert.equal(await a.executeJavaScript('scrollY'),620);
  await click('save-page');
  await until(()=>run('document.getElementById("save-page").getAttribute("aria-pressed")==="true"'),'page bookmarked');
  await click('history');
  await until(async()=>!attached()&&await run('!document.getElementById("history-menu").hidden'),'native view yields to history popup');
  assert(await run('document.getElementById("history-list").textContent.includes("SQLite 和 PostgreSQL")'));
  assert(await run('document.getElementById("history-list").textContent.includes("SQLite · 选择与部署")'));
  await click('clear-history');
  assert(await run('document.getElementById("history-list").textContent.includes("还没有")'));
  await run('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape"}));true');
  assert.equal((await page('SQLite · 选择与部署')).id,a.id);
  await click('history');
  assert(await run('document.getElementById("history-list").textContent.includes("还没有")'),'opening a menu must not reinsert cleared history');
  await run('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape"}));true');
  await page('SQLite · 选择与部署');
  await click('favorites');
  await until(async()=>!attached()&&await run('document.getElementById("saved-list").textContent.includes("SQLite · 选择与部署")'),'stored bookmark in favorites');
  await run('document.querySelector("#saved-list .entry").click();true');
  const reopened=await page('SQLite · 选择与部署');
  assert.notEqual(reopened.id,a.id);
  await run('document.querySelector(".tab-item.selected .tab-close").click();true');
  await until(()=>!webContents.getAllWebContents().some(w=>w.id===reopened.id),'closing tab releases its native view');
  await tab(0);await page('SQLite · 选择与部署');
  const prevLoads=await a.executeJavaScript('performance.timeOrigin');
  await click('reload-web');
  await until(async()=>{try{return await a.executeJavaScript('performance.timeOrigin')!==prevLoads;}catch{return false;}},'normal reload');
  await click('webback');
  await until(()=>run('!document.body.classList.contains("viewing")&&document.activeElement.id==="source-0"'),'leave original returns to original search result');
  await click('settings');await click('connection');
  await run('document.getElementById("search-key").value="local-test-key";document.getElementById("model-key").value="local-test-model";document.getElementById("config").requestSubmit();true');
  await until(()=>run('!document.getElementById("dialog").open'),'settings saved');
  await click('settings');await click('connection');
  await until(()=>run('!document.getElementById("clear-model").disabled'),'models independently present');
  await click('clear-model');
  await until(async()=>{const c=await run('window.gridExplore.config()');return c.search&&!c.model;},'disconnect model leaves search');
  assert(!JSON.stringify(await run('localStorage.getItem("grid-explore-preferences-v1")')).includes('local-test'));
  await click('cancel-settings');
  if(process.env.GRID_READER_SCREENSHOT){
    await win.setContentSize(1230,850);
    await run('document.activeElement.blur();true');
    await click('favorites');await wait(380);await win.capturePage();await wait(120);
    fs.writeFileSync(process.env.GRID_READER_SCREENSHOT,(await win.capturePage()).toPNG());
  }
  await new Promise(resolve=>{win.webContents.once('did-finish-load',resolve);win.webContents.reload();});
  await until(()=>run('document.activeElement.id==="query"'),'reload chrome');
  await click('favorites');
  assert(await run('document.getElementById("saved-list").textContent.includes("SQLite · 选择与部署")'));
  await click('history');
  assert(await run('document.getElementById("history-list").textContent.includes("还没有")'));
  console.log('PASS reader loop: per-tab WebContents/history/scroll, previous/next/reload, popup cover, bookmark/reopen/reload, clear history, close cleanup, independent keys');
  app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});
setTimeout(()=>{console.error('timeout');app.exit(1);},26000).unref();
