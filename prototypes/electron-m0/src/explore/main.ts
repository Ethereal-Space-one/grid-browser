import { app,BrowserWindow,ipcMain,session,shell,dialog,clipboard } from 'electron';
import path from 'node:path';
import { writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import { classifyInput,checkedUrl } from '../intent';
import { assertTrustedUi } from '../browser/ui-sender';
import { searchHitSchema } from '../contracts/browsing';
import { sources,query } from './sources';
import { Readers } from './readers';
import { readerRequestDecision } from './reader-policy';
import { ExploreWorkspace, WorkspaceStorageError } from './workspace';
import { ExploreFavorites } from './favorites';

const smoke=process.argv.includes('--explore-smoke');
const profile=app.getPath('userData');
const exploreProfile=path.join(profile,'search-branches-preview');
app.setPath('userData',exploreProfile);
app.setPath('sessionData',exploreProfile);
const sample=process.env.GRID_EXPLORE_SAMPLE==='1';
const workspace=new ExploreWorkspace(exploreProfile,sample);
const favorites=new ExploreFavorites(exploreProfile,sample);
let favoritesLoaded=false;
const ownsProfile=smoke||app.requestSingleInstanceLock();
if(!ownsProfile)app.quit();
app.on('second-instance',()=>{if(win?.isMinimized())win.restore();win?.focus();});
const page=path.join(__dirname,'index.html');
const pageUrl=pathToFileURL(page).href;
const secret=z.string().trim().max(512);
let searchKey=smoke?'':process.env.GRID_SEARCH_API_KEY||'';
let modelKey=smoke?'':process.env.GRID_MODEL_API_KEY||'';
let win:BrowserWindow|undefined;
let readers:Readers|undefined;
const jobs=new Map<string,AbortController>();
const providers=sources({search:()=>searchKey,model:()=>modelKey});
const id=z.string().regex(/^[a-z0-9-]{1,72}$/i);
function action(name:string,fn:(...args:unknown[])=>unknown){
  ipcMain.handle('explore:'+name,(event,...args:unknown[])=>{assertTrustedUi(event,win?.webContents,pageUrl);return fn(...args);});
}
function job(keyValue:unknown,fn:(signal:AbortSignal)=>Promise<unknown>) {
  const key=id.parse(keyValue);
  jobs.get(key)?.abort();
  const c=new AbortController();jobs.set(key,c);
  return fn(c.signal).finally(()=>{if(jobs.get(key)===c)jobs.delete(key);});
}
const docs = [
  {title:'SQLite · When To Use SQLite',url:'https://sqlite.org/whentouse.html',site:'sqlite.org',date:null,snippet:'示例摘录：SQLite 同一时刻只允许一个写入者；读和写的限制与部署方式有关。'},
  {title:'PostgreSQL · Concurrency Control',url:'https://www.postgresql.org/docs/current/mvcc.html',site:'postgresql.org',date:null,snippet:'示例摘录：文档介绍多个会话同时访问同一数据时的并发控制。'},
  {title:'SQLite · Online Backup API',url:'https://sqlite.org/backup.html',site:'sqlite.org',date:null,snippet:'示例摘录：在线备份接口可复制数据库内容。'},
  {title:'PostgreSQL · Backup and Restore',url:'https://www.postgresql.org/docs/current/backup.html',site:'postgresql.org',date:null,snippet:'示例摘录：官方文档列出 SQL 转储、文件系统备份和持续归档。'}
];
action('favorites-read',legacy=>{
  if(smoke)return {saved:[],pages:[]};
  const data=favorites.load(legacy);
  favoritesLoaded=true;
  return data;
});
action('favorites-save',value=>{
  if(smoke||!favoritesLoaded)throw new Error('Favorites unavailable');
  return favorites.save(value);
});
action('workspace-read',()=>smoke?{state:null,warning:false}:workspace.read());
action('workspace-save',value=>{
  try{if(!smoke)workspace.save(value);return {ok:true};}
  catch(e){return {ok:false,issue:e instanceof WorkspaceStorageError?e.kind:'unavailable'};}
});
action('workspace-export-drafts',async value=>{
  const content=z.string().min(1).max(4_000_000).parse(value);
  if(smoke||!win)throw new Error('Window not available');
  const result=await dialog.showSaveDialog(win,{title:'导出探索草稿',defaultPath:'Grid-Explore-drafts.md',filters:[{name:'Markdown',extensions:['md']}]});
  if(result.canceled||!result.filePath)return false;
  if(path.extname(result.filePath).toLowerCase()!=='.md')throw new Error('Expected a Markdown filename');
  await writeFile(result.filePath,content,{encoding:'utf8',mode:0o600,flag:'wx'});
  return true;
});
action('workspace-clear',()=>{if(!smoke)workspace.clear();});
action('workspace-copy-draft',async value=>{if(!smoke)await clipboard.writeText(z.string().max(512).parse(value));});
action('config',()=>({search:!!searchKey,model:!!modelKey,sample}));
action('keys',(s,m)=>{const a=secret.parse(s),b=secret.parse(m);if(a)searchKey=a;if(b)modelKey=b;return {search:!!searchKey,model:!!modelKey,sample};});
action('intent',v=>classifyInput(z.string().max(8192).parse(v)));
action('reader-select',tab=>readers?.select(id.parse(tab)));
action('reader-close',tab=>readers?.close(id.parse(tab)));
action('history-clear',epoch=>readers?.clearHistory(z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).parse(epoch)));
action('open-system',()=>{if(!readers)throw new Error('没有打开网页');return shell.openExternal(readers.original());});
action('reader-cover',on=>readers?.cover(z.boolean().parse(on)));
action('open',v=>readers?.open(checkedUrl(z.string().max(8192).parse(v))));
action('back',()=>readers?.exit());
action('reader-move',direction=>readers?.move(z.enum(['back','forward','reload']).parse(direction)));
action('clear-key',kind=>{
  const field=z.enum(['search','model']).parse(kind);
  if(field==='search')searchKey='';else modelKey='';
  for(const [key,controller] of jobs)if(key.endsWith(field==='search'?'-s':'-m'))controller.abort();
  return {search:!!searchKey,model:!!modelKey,sample};
});
action('cancel',k=>{jobs.get(id.parse(k))?.abort();});
action('search',(k,v)=>job(k,async signal=>{
  const q=query.parse(v);
  if(sample){
    if(q==='模拟搜索失败')throw new Error('示例：搜索服务暂不可用');
    return /备份|恢复/.test(q)?docs.slice(2):/并发|写入/.test(q)?docs.slice(0,2):docs;
  }
  if(!searchKey)throw new Error('还没有配置 Search API key');
  return providers.search(q,signal);
}));
action('organize',(k,o,q,h)=>job(k,async signal=>{
  const original=query.parse(o),current=query.parse(q),hits=z.array(searchHitSchema).max(10).parse(h);
  if(sample)return hits.length===4?[{label:'并发写入',query:'SQLite PostgreSQL 并发写入 官方文档',sourceIds:[1,2]},{label:'备份恢复',query:'SQLite PostgreSQL 备份恢复 官方文档',sourceIds:[3,4]}]:[];
  if(!modelKey)return [];
  return providers.organize(original,current,hits,signal);
}));
void app.whenReady().then(async()=>{
  if(!ownsProfile)return;
  const sites=session.fromPartition('persist:grid-search-branches');
  sites.setPermissionRequestHandler((_web,_permission,cb)=>cb(false));sites.setPermissionCheckHandler(()=>false);
  sites.on('will-download',event=>event.preventDefault());
  sites.webRequest.onBeforeRequest((details,callback)=>{
    const decision=readerRequestDecision(details);
    callback({cancel:decision!=='allow'});
    if(decision==='submission-blocked'&&details.webContentsId!==undefined){
      readers?.submissionBlocked(details.webContentsId);
    }
  });
  win=new BrowserWindow({width:1120,height:790,minWidth:520,minHeight:420,title:'Grid · 分支检索预览',webPreferences:{preload:path.join(__dirname,'preload.cjs'),sandbox:true,nodeIntegration:false,contextIsolation:true}});
  win.webContents.on('did-start-navigation',details=>{if(details.isMainFrame&&!details.isSameDocument){readers?.dispose();readers=new Readers(win!);}});
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  win.webContents.on('will-navigate',e=>e.preventDefault());
  readers=new Readers(win);
  win.on('resize',()=>readers?.resize());
  let closing=false,allowClose=false;
  win.on('close',event=>{
    if(allowClose||smoke||win?.webContents.isDestroyed())return;
    event.preventDefault();if(closing)return;
    closing=true;
    const window=win!;
    let timeout:ReturnType<typeof setTimeout>|undefined;
    void Promise.race([
      window.webContents.executeJavaScript('window.gridPrepareClose?.()'),
      new Promise<boolean>(resolve=>{timeout=setTimeout(()=>resolve(false),2000);})
    ]).catch(()=>false).then(async saved=>{
      clearTimeout(timeout);
      if(window.isDestroyed())return;
      if(saved!==true){
        const {response}=await dialog.showMessageBox(window,{
          type:'warning',message:'本次探索没有保存',detail:'关闭后，最近的改动可能丢失。选择「继续使用」可重试保存或复制未保存的草稿。',
          buttons:['继续使用','不保存并关闭'],defaultId:0,cancelId:0,
        });
        if(response!==1){await window.webContents.executeJavaScript('window.gridCancelClose?.()').catch(()=>{});closing=false;return;}
      }
      allowClose=true;window.close();
    }).catch(()=>{void window.webContents.executeJavaScript('window.gridCancelClose?.()').catch(()=>{});closing=false;});
  });
  win.on('closed',()=>{for(const c of jobs.values())c.abort();readers?.dispose();readers=undefined;win=undefined;app.quit();});
  await win.loadFile(page);
  if(smoke){
    const state=await win.webContents.executeJavaScript(`(async()=>{
      const cfg=await window.gridExplore.config();
      return {ready:!!document.querySelector('#chrome .brand-logo') &&
        document.querySelectorAll('#tabs .tab-title').length===1 &&
        document.querySelector('#stage').inert && !!document.querySelector('#query'),
        credentialFree:!cfg.search&&!cfg.model};
    })()`);
    if(!state.ready||!state.credentialFree){app.exit(1);return;}
    console.log(JSON.stringify({explorePackage:'passed',...state}));app.exit(0);
  }
}).catch(error=>{console.error('Grid could not start:',error.message);app.exit(1);});
