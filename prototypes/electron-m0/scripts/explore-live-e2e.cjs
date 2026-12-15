const assert=require('node:assert/strict');
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
delete process.env.GRID_EXPLORE_SAMPLE;
if(!process.env.GRID_SEARCH_API_KEY||!process.env.GRID_MODEL_API_KEY){
  console.error('Provide Search and Model keys only in this process.');
  process.exit(2);
}
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'grid-explore-live-'));
app.setPath('userData',dir);
const calls=[], fetchLive=global.fetch;
global.fetch=async (url,options)=>{
  if(new URL(url).origin!=='https://api.deepseek.com')return fetchLive(url,options);
  const call={path:new URL(url).pathname,q:JSON.parse(options.body).query};
  calls.push(call);const result=await fetchLive(url,options);call.status=result.status;return result;
};
require('../dist/explore/main.js');
delete process.env.GRID_SEARCH_API_KEY;delete process.env.GRID_MODEL_API_KEY;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,label){for(let i=0;i<135;i++){const v=await fn();if(v)return v;await sleep(155);}throw new Error('Timeout: '+label);}
app.whenReady().then(async()=>{
  const win=await until(()=>BrowserWindow.getAllWindows()[0],'window');
  const js=x=>win.webContents.executeJavaScript(x);
  const click=id=>js(`document.getElementById(${JSON.stringify(id)}).click();true`);
  const count=()=>js('document.querySelectorAll("#sources li").length');
  const searches=()=>calls.filter(x=>x.path.endsWith('/search'));
  await until(()=>js('document.activeElement.id==="query"'),'composer');
  await js(`(()=>{const i=document.querySelector('#query');i.value='SQLite online backup API official documentation';i.dispatchEvent(new Event('input'));document.querySelector('#command').requestSubmit()})()`);
  const firstCount=await until(count,'real sources');
  await until(()=>js('!!document.querySelector("#dir-0")'),'real model directions');
  await click('toggle');
  const direction=await js('document.querySelector("#dir-0 small").textContent');
  const refs=await js('document.querySelectorAll("#directions .choice:first-child .direction-references button").length');
  assert(refs>=1&&refs<=3);
  await js('document.querySelector("#directions .choice:first-child .direction-references button").click();true');
  assert.match(await js('document.activeElement.id'),/^source-/);
  assert.deepEqual(calls.map(c=>c.status),[200,200],'links and evidence never trigger another API call');
  await click('dir-0');
  await until(()=>searches()[1]?.status===200,'explicit second search');
  await until(()=>js('!!document.querySelector("#source-0") && !document.querySelector("#up").hidden'),'second sources');
  assert.equal(searches()[1].q,direction);
  const secondCount=await count();
  await until(()=>js('!document.querySelector("#direction-status").textContent.startsWith("正在")'),'second model settled');
  await click('up');
  assert.equal(await count(),firstCount);
  assert.equal(searches().length,2);
  console.log(JSON.stringify({status:'passed',firstCount,route:direction,references:refs,secondCount,apiStatuses:calls.map(c=>c.status)}));
  app.exit(0);
}).catch(e=>{console.error(e.message,JSON.stringify(calls.map(({path,status})=>({path,status}))));app.exit(1);});
app.on('quit',()=>{try{fs.rmSync(dir,{recursive:true,force:true});}catch{}});
setTimeout(()=>app.exit(3),92000).unref();
