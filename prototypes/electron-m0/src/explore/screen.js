'use strict';
const api=window.gridExplore, $=id=>document.getElementById(id);
const compact=s=>s.trim().replace(/\s+/g,' ');
const key='grid-explore-preferences-v1';
let cfg={sample:false,model:false,search:false};
let reduced=false, saved=new Set(), pages=new Map();
let favoriteReady=false,favoriteWriting=false,favoriteWarning=false;
const legacySaved=new Set(),legacyPages=new Map();
const history=[];
let historyEpoch=0;
function canBookmark(s){
  try{const u=new URL(s);return typeof s==='string'&&s.length<=8192&&!u.username&&!u.password&&(u.protocol==='https:'||u.protocol==='http:'&&['localhost','127.0.0.1'].includes(u.hostname));}catch{return false;}
}
try{
  const p=JSON.parse(localStorage.getItem(key)||'{}');
  reduced=p.reduced===true;
  if(Array.isArray(p.saved))for(const q of p.saved.slice(0,100))if(typeof q==='string'&&q&&[...q].length<=128)legacySaved.add(q);
  if(Array.isArray(p.pages))for(const row of p.pages.slice(0,100))if(Array.isArray(row)&&canBookmark(row[0])&&typeof row[1]==='string')legacyPages.set(row[0],row[1].slice(0,170));
}catch{}
const prefs=()=>{try{localStorage.setItem('grid-explore-motion-v1',String(reduced));}catch{}};
try{const motion=localStorage.getItem('grid-explore-motion-v1');if(motion!==null)reduced=motion==='true';}catch{}
function applyFavorites(value){saved=new Set(value.saved);pages=new Map(value.pages);}
function favoriteNotice(message){
  for(const id of ['favorite-status','page-favorite-status']){
    const out=$(id);out.textContent=message;out.hidden=!message;
  }
}
async function writeFavorites(nextSaved,nextPages,focusRow){
  if(!favoriteReady||favoriteWriting)return;
  favoriteWriting=true;favoriteNotice('');paintSaved();markPage();
  let committed=false;
  try{
    applyFavorites(await api['favorites-save']({saved:[...nextSaved],pages:[...nextPages]}));
    committed=true;favoriteNotice('收藏已更新');
  }catch{favoriteNotice('未能保存收藏，原有收藏未更改。');}
  finally{
    favoriteWriting=false;paintSaved();markPage();
    if(focusRow&&menu==='favorites') (committed?$('favorites'):focusRow())?.focus({preventScroll:true});
  }
}
const applyMotion=()=>{document.documentElement.classList.toggle('reduce-motion',reduced);$('reduce').checked=reduced;};
function blank(){return {id:crypto.randomUUID(),root:null,current:null,draft:'',rounds:new Map()};}
let tabs=[blank()], active=tabs[0], renderedRound, seenHits, seenDirections, seenVisited;
let pendingIntent=0,switchSequence=0,pageWasOpen=false,readingTab,menu;
const MAX_TABS=12, MAX_CLOSED=100;
let closedTabs=[],movingTab=false,recoveryFor=null;
let workspaceReady=false,workspaceBlocked=false,workspaceResetting=false,saveTimer,lastWorkspace='',writes=Promise.resolve(true);
function workspaceNotice(message){
  const copy=!!message;
  for(const id of ['workspace-status','workspace-inline-status']){$(id).textContent=message;$(id).hidden=!copy;}
  $('workspace-recovery').hidden=!copy;
  $('workspace-retry').hidden=workspaceBlocked;
  const tab=recoveryFor||active;
  $('workspace-copy-branch').hidden=!tab.rounds.get(tab.current)?.branchDraft;
}
function serializeTab(t){
  return {id:t.id,root:t.root?.id||null,current:t.current,draft:t.draft,
    rounds:[...t.rounds.values()].map(n=>({
      id:n.id,query:n.query,parent:n.parent,hits:n.hits,directions:n.directions,
      status:n.status==='searching'||n.interrupted?'interrupted':n.status,
      directionStatus:n.directionStatus==='pending'?'':n.directionStatus,
      scroll:Math.min(10000000,Math.max(0,n.scroll)),
      ...(n.id!==t.current&&n.topDraft!==undefined&&n.topDraft!==n.query?{topDraft:n.topDraft}:{}),
      ...(n.branchDraft?{branchDraft:n.branchDraft}:{}),
    }))};
}
function workspaceState(open=tabs,selected=active,closed=closedTabs){
  const tabs=open.map(serializeTab);
  const extra=[...tabs,...closed].some(t=>t.rounds.some(n=>n.topDraft!==undefined||n.branchDraft!==undefined));
  const state={version:extra?3:closed.length?2:1,active:selected.id,tabs};
  if(closed.length)state.closed=closed;
  return state;
}
function snapshot(open=tabs,selected=active,closed=closedTabs){
  if(!closed.length&&open.length===1&&!open[0].root&&!open[0].draft)return '';
  return JSON.stringify(workspaceState(open,selected,closed));
}
function enqueue(fn){
  const result=writes.then(fn);
  writes=result.catch(()=>false);
  return writes;
}
async function persist(next){
  if(next===lastWorkspace)return;
  if(next)await api['workspace-save'](JSON.parse(next));
  else await api['workspace-clear']();
  lastWorkspace=next;
}
const saveError='未能保存本次探索。刚才输入的内容仍在，请重试或复制草稿。';
const blockedError='未能读取上次探索，原记录未覆盖。新输入无法保存，请先复制草稿。';
function flushWorkspace(){
  clearTimeout(saveTimer);
  return enqueue(async()=>{
    if(workspaceResetting)return false;
    stow();
    if(!workspaceReady)return false;
    if(workspaceBlocked){
      if(!tabs.some(t=>t.root||t.draft))return true;
      workspaceNotice(blockedError);return false;
    }
    try{
      // A write acknowledges only the bytes it actually committed.
      let sent;
      do{stow();sent=snapshot();await persist(sent);stow();}
      while(sent!==snapshot());
      if(!recoveryFor)workspaceNotice('');
      return true;
    }catch{workspaceNotice(saveError);return false;}
  });
}
window.gridFlushWorkspace=()=>flushWorkspace();
let closeFocus;
window.gridPrepareClose=async()=>{
  closeFocus=document.activeElement;
  document.body.inert=true;
  return flushWorkspace();
};
window.gridCancelClose=()=>{
  document.body.inert=false;
  if(closeFocus?.isConnected)closeFocus.focus({preventScroll:true});
};
function scheduleWorkspace(){
  if(!workspaceReady||workspaceResetting)return;
  if(workspaceBlocked){
    if(tabs.some(t=>t.root||t.draft))workspaceNotice(blockedError);
    return;
  }
  clearTimeout(saveTimer);saveTimer=setTimeout(flushWorkspace,180);
}
function hydrate(t){
  const rounds=new Map(t.rounds.map(n=>[n.id,{
    ...n,children:[],version:0,restored:true,interrupted:n.status==='interrupted',
    status:n.status==='ready'?'ready':'error',
    error:n.status==='interrupted'?'上次检索尚未完成，点重试才会联网。':'上次检索未完成，可手动重试。',
  }]));
  for(const n of rounds.values())if(n.parent)rounds.get(n.parent).children.push(n.id);
  const current=rounds.get(t.current);
  if(current)current.topDraft=t.draft===current.query?undefined:t.draft;
  return {...t,root:rounds.get(t.root)||null,rounds};
}
function restoreWorkspace(stored){
  if(stored.warning){
    workspaceBlocked=true;workspaceNotice(blockedError);
    return;
  }
  if(!stored.state)return;
  lastWorkspace=JSON.stringify(stored.state);
  tabs=stored.state.tabs.map(hydrate);
  closedTabs=stored.state.closed||[];
  active=tabs.find(t=>t.id===stored.state.active);
}

const here=()=>active.rounds.get(active.current);
function button(label,fn,className=''){
  const b=document.createElement('button');b.type='button';b.textContent=label;b.className=className;b.onclick=fn;return b;
}
function svg(icon){const ns='http://www.w3.org/2000/svg', el=document.createElementNS(ns,'svg'), use=document.createElementNS(ns,'use');el.setAttribute('aria-hidden','true');use.setAttribute('href','#'+icon);el.append(use);return el;}
function flash(msg){$('global').textContent=msg;$('global').hidden=!msg;}
function showSend(){$('command').querySelector('.send').hidden=!$('query').value.trim();}
function stow(){if(!pageWasOpen&&here())here().scroll=window.scrollY;}
function popup(which){
  const before=menu;menu=which;
  for(const name of ['favorites','history','settings']){
    $(name).setAttribute('aria-expanded',String(which===name));
    $(name==='favorites'?'favorite-menu':name+'-menu').hidden=which!==name;
  }
  if(pageWasOpen&&!!before!==!!which)void api['reader-cover'](!!which||$('dialog').open).catch(()=>{});
}
function record(kind,key,title){
  if(!key)return;
  const i=history.findIndex(h=>h.kind===kind&&h.key===key);
  if(i===0){if(history[0].title!==title){history[0].title=title;if(menu==='history')paintHistory();}return;}
  if(i>0)history.splice(i,1);
  history.unshift({kind,key,title});if(history.length>80)history.pop();
  if(menu==='history')paintHistory();
}
function showDock(open){$('dock').dataset.open=String(open);$('toggle').setAttribute('aria-expanded',String(open));$('routes').inert=!open;}
let editOrigin;
function closeEdit(restore=false){
  $('edit-form').hidden=true;$('suggestions').hidden=false;
  if(restore&&editOrigin?.isConnected)editOrigin.focus({preventScroll:true});
  editOrigin=null;
}
function edit(value,origin){
  const n=here();if(!n)return;
  editOrigin=origin;$('edit-term').value=n.branchDraft||value;
  $('edit-form').hidden=false;$('suggestions').hidden=true;$('edit-term').focus();
}
function renderManual(){ $('manual').textContent=here()?.branchDraft?'继续编辑未提交的检索词':'＋ 自己写检索词'; }
function setTopDraft(t,value){
  t.draft=value;
  const n=t.rounds.get(t.current);
  if(n)n.topDraft=value===n.query?undefined:value;
}
function label(t){return t.root?.query||t.page?.title||t.page?.url||'新探索';}
function renderTabs(){
  const wrap=$('tabs');
  wrap.replaceChildren(...tabs.map(t=>{
    const item=document.createElement('span');item.className='tab-item';item.classList.toggle('selected',t===active);
    const b=button(label(t),()=>void activate(t),'tab-title');b.id='tab-'+t.id;b.title=label(t);
    if(t===active)b.setAttribute('aria-current','page');
    const x=button('×',()=>void remove(t),'tab-close');x.id='close-'+t.id;x.setAttribute('aria-label','关闭标签页：'+label(t));
    item.append(b,x);return item;
  }));
}
function renderBar(){
  const marked=!!here()&&saved.has(here().query);
  $('favorites').classList.toggle('saved',marked);
  $('save').disabled=!here()||!favoriteReady||favoriteWriting;
  $('save').textContent=marked?'移除当前问题收藏':'收藏当前问题';
  const tab=document.getElementById('tab-'+active.id);
  if(tab&&tab.textContent!==label(active)){tab.textContent=label(active);tab.title=label(active);}
}
function activeView(){
  const n=here();
  $('window').dataset.home=String(!n);$('stage').inert=!n;
  $('query').value=active.draft;showSend();render();
}
async function activate(t,focus=true){
  if(!tabs.includes(t)||t===active)return;
  const seq=++switchSequence;++pendingIntent;stow();
  active=t;popup(null);showDock(false);closeEdit();flash('');
  renderTabs();activeView();scheduleWorkspace();
  await api['reader-select'](t.id).catch(()=>{});
  if(seq!==switchSequence||t!==active)return;
  const id=t.current, tab=document.getElementById('tab-'+t.id);
  tab?.scrollIntoView({block:'nearest',inline:'nearest'});
  requestAnimationFrame(()=>{if(t===active&&id===t.current&&!pageWasOpen)window.scrollTo(0,here()?.scroll||0);});
  if(focus){if(here()||pageWasOpen)tab?.focus({preventScroll:true});else $('query').focus({preventScroll:true});}
}
function makeTab(){
  if(tabs.length>=MAX_TABS){flash('最多同时打开 12 个标签页，请先关闭一个。');return null;}
  const t=blank();tabs.push(t);return t;
}
function addTab(){const t=makeTab();if(t)void activate(t);}
function abort(n){
  n.version++;
  if(n.status==='searching')void api.cancel(n.id+'-s').catch(()=>{});
  if(n.directionStatus==='pending')void api.cancel(n.id+'-m').catch(()=>{});
}
function clear(t){for(const n of t.rounds.values())abort(n);t.rounds.clear();}
// Compute the next layout but don't apply it until that exact revision is saved.
async function moveTab(plan,fail,allowWhileBlocked=false){
  if(movingTab||!workspaceReady||workspaceResetting)return;
  movingTab=true;
  try{
    await enqueue(async()=>{
      for(;;){
        stow();
        const before=snapshot();
        const next=plan();
        if(!next)return true;
        if(workspaceBlocked){
          if(!allowWhileBlocked||next.snapshot!==before){fail(blockedError);return false;}
        }else{
          try{await persist(next.snapshot);}
          catch{fail(saveError);return false;}
        }
        stow();
        if(before!==snapshot())continue;
        recoveryFor=null;
        if(!workspaceBlocked)workspaceNotice('');
        next.apply();
        return true;
      }
    });
  }finally{movingTab=false;}
}
function closeFailure(t,message){
  recoveryFor=t;
  workspaceNotice(message);
  document.getElementById('close-'+t.id)?.focus({preventScroll:true});
}
async function remove(t){
  const replacement=blank();
  await moveTab(()=>{
    const i=tabs.indexOf(t);if(i<0)return null;
    const hasWork=!!(t.root||t.draft);
    if(hasWork&&closedTabs.length>=MAX_CLOSED){
      closeFailure(t,'已关闭的探索已满。请从「记录」删除一条不再需要的记录后重试。');return null;
    }
    const open=tabs.filter(tab=>tab!==t);
    if(!open.length)open.push(replacement);
    const selected=t===active?open[Math.min(i,open.length-1)]:active;
    const closed=hasWork?[serializeTab(t),...closedTabs]:closedTabs;
    return {snapshot:snapshot(open,selected,closed),apply(){
      tabs=open;closedTabs=closed;
      clear(t);void api['reader-close'](t.id).catch(()=>{});
      if(t===active)void activate(selected);
      else{renderTabs();document.getElementById('tab-'+active.id)?.focus({preventScroll:true});}
    }};
  },message=>closeFailure(t,message),true);
}
async function reopenClosed(record){
  const t=hydrate(record);
  await moveTab(()=>{
    if(!closedTabs.includes(record))return null;
    const placeholder=tabs.length===1&&!active.root&&!active.draft&&!active.page?active:null;
    if(!placeholder&&tabs.length>=MAX_TABS){flash('最多同时打开 12 个标签页，请先关闭一个。');return null;}
    const open=placeholder?[t]:[...tabs,t];
    const closed=closedTabs.filter(item=>item!==record);
    return {snapshot:snapshot(open,t,closed),apply(){
      tabs=open;closedTabs=closed;
      if(placeholder)void api['reader-close'](placeholder.id).catch(()=>{});
      void activate(t);
    }};
  },message=>{workspaceNotice(message);popup(null);$('history').focus({preventScroll:true});});
}
async function forgetClosed(record){
  if(!window.confirm('删除这条已关闭记录？其中的草稿、分支和摘录将无法从 Grid 恢复。'))return;
  await moveTab(()=>{
    if(!closedTabs.includes(record))return null;
    const closed=closedTabs.filter(item=>item!==record);
    return {snapshot:snapshot(tabs,active,closed),apply(){closedTabs=closed;paintHistory();$('history').focus({preventScroll:true});}};
  },message=>{workspaceNotice(message);popup(null);$('history').focus({preventScroll:true});});
}

function change(t,n,focus=true){
  stow();++pendingIntent;t.current=n.id;setTopDraft(t,n.topDraft??n.query);
  showDock(false);closeEdit();flash('');activeView();scheduleWorkspace();
  requestAnimationFrame(()=>{if(t===active&&t.current===n.id&&!pageWasOpen){window.scrollTo(0,n.scroll);if(focus)$('title').focus({preventScroll:true});}});
}
function newRound(t,q,parent){
  q=compact(q);if(!q||t!==active)return;
  if([...q].length>128){flash('检索词最多 128 字。');return;}
  if(parent){
    const prior=parent.children.map(id=>t.rounds.get(id)).find(n=>n?.query===q);
    if(prior){change(t,prior);return true;}
  }else if(t.root?.query===q){change(t,t.root);return true;}
  else clear(t);
  if(t.rounds.size>=64){flash('这个问题已有 64 轮检索，可以新建一个标签继续。');return;}
  const n={id:crypto.randomUUID(),query:q,parent:parent?.id,children:[],hits:[],directions:[],status:'searching',directionStatus:'',error:'',version:0,scroll:0};
  if(parent)parent.children.push(n.id);else t.root=n;
  t.rounds.set(n.id,n);change(t,n);void fetchRound(t,n);return true;
}
function sync(t,n){if(t===active&&t.current===n.id)render();scheduleWorkspace();}
async function fetchRound(t,n){
  const version=++n.version, startedIn=historyEpoch;
  const live=()=>version===n.version&&t.rounds.get(n.id)===n;
  n.status='searching';n.error='';n.restored=false;n.interrupted=false;n.directions=[];n.directionStatus='';
  sync(t,n);
  if(!cfg.search&&!cfg.sample){n.status='error';n.error='还没有配置 Search API。';sync(t,n);if(t===active&&t.current===n.id)showConfig();return;}
  try{
    const hits=await api.search(n.id+'-s',n.query);
    if(!live())return;
    n.hits=hits;n.status='ready';if(startedIn===historyEpoch)record('query',n.query,n.query);sync(t,n);
    if(!hits.length||(!cfg.model&&!cfg.sample))return;
    n.directionStatus='pending';sync(t,n);
    try{
      const d=await api.organize(n.id+'-m',t.root.query,n.query,hits);
      if(!live())return;
      n.directions=d;n.directionStatus=d.length?'':'empty';
    }catch{if(!live())return;n.directionStatus='failed';}
    sync(t,n);
  }catch(e){
    if(!live())return;
    const code=String(e?.message).match(/DeepSeek 返回 HTTP (\d{3})/)?.[1];
    const message={
      '401':'搜索密钥未通过验证，请在设置中更新。',
      '402':'搜索账户余额不足，请检查服务账号。',
      '403':'该密钥没有搜索权限，请检查 Search API 权限。',
      '429':'搜索请求太频繁，请稍后重试。'
    }[code]||(/响应超时/.test(String(e?.message))?'搜索超时，可以重试。':'搜索未完成，请检查服务配置或重试。');
    n.status='error';n.error=cfg.sample?'示例：搜索服务暂不可用。':message;sync(t,n);
  }
}
function stop(t,n){
  abort(n);
  if(n.status==='searching'){n.status='error';n.error='已取消检索。';}
  n.directionStatus='';sync(t,n);
}
function renderSources(n){
  $('sources').replaceChildren(...n.hits.map((h,i)=>{
    const li=document.createElement('li'), mark=document.createElement('span'), content=document.createElement('div'), host=document.createElement('div');
    mark.className='sigil';mark.setAttribute('aria-hidden','true');host.className='host';
    const domain=h.site||new URL(h.url).hostname;mark.textContent=Array.from(domain)[0]?.toUpperCase()||'·';
    host.textContent=[domain,h.date].filter(Boolean).join(' · ');
    const link=button(h.title,()=>void openSource(h.url,link.id),'source-title');link.id='source-'+i;link.title=h.url;link.append(svg('e'));
    const snippet=document.createElement('p');snippet.className='snippet';snippet.textContent=h.snippet||'未提供搜索摘要。';
    content.append(host,link,snippet);li.append(mark,content);return li;
  }));
}
function renderDirections(n){
  $('directions').replaceChildren(...n.directions.map((d,i)=>{
    const box=document.createElement('div');box.className='choice';
    const route=button('',()=>newRound(active,d.query,n),'route'), title=document.createElement('strong'), q=document.createElement('small');
    route.id='dir-'+i;title.textContent=d.label;q.textContent=d.query;route.append(title,q);
    const editButton=button('',()=>edit(d.query,editButton),'edit');editButton.id='edit-'+i;
    editButton.setAttribute('aria-label','改词：'+d.label);editButton.append(svg('p'));
    const line=document.createElement('div');line.className='choice-line';line.append(route,editButton);box.append(line);
    const references=document.createElement('div');references.className='direction-references';
    references.setAttribute('aria-label','方向的资料依据');
    const prefix=document.createElement('span');prefix.textContent='依据';references.append(prefix);
    for(const id of d.sourceIds){
      const source=n.hits[id-1];if(!source)continue;
      const link=button(String(id),()=>{
        const row=$('source-'+(id-1));
        row?.scrollIntoView({block:'center',behavior:reduced?'instant':'auto'});
        row?.focus({preventScroll:true});
      });
      link.title=source.title;link.setAttribute('aria-label','定位资料 '+id+'：'+source.title);references.append(link);
    }
    if(references.children.length>1)box.append(references);
    return box;
  }));
}
function render(){
  const n=here();
  renderBar();
  if(!n){renderedRound=null;return;}
  renderManual();
  $('up').hidden=!n.parent;
  const status=n.status==='searching'?'正在检索资料…':n.status==='error'?n.error:n.hits.length?n.hits.length+' 条来源 · '+(n.restored?'上次保存的摘录 · 未刷新':cfg.sample?'固定样例':'搜索摘录'):'没有找到资料，可以换个问法。';
  if($('count').textContent!==status)$('count').textContent=status;
  $('retry').hidden=n.status!=='error';$('stop').hidden=n.status!=='searching'&&n.directionStatus!=='pending';
  const note=n.directionStatus==='pending'?'正在整理可查的方向。你可以先看原文。':n.directionStatus==='failed'?'方向暂不可用，可以自己输入检索词。':n.directionStatus==='empty'?'没有找到有明确依据的方向，你仍可自己写检索词。':'';
  $('direction-status').hidden=!note;
  if($('direction-status').textContent!==note)$('direction-status').textContent=note;
  if(n!==renderedRound||n.directions!==seenDirections){renderDirections(n);seenDirections=n.directions;}
  if(n!==renderedRound||n.hits!==seenHits){renderSources(n);seenHits=n.hits;}
  const signature=n.id+';'+n.children.join(',');
  if(signature!==seenVisited){
    $('visited').replaceChildren(...n.children.map(id=>active.rounds.get(id)).filter(Boolean).map(child=>button('↳ '+child.query,()=>change(active,child),'menu-row')));
    $('visited').hidden=!n.children.length;seenVisited=signature;
  }
  renderedRound=n;
}
function updateConfig(){
  $('cfg-status').textContent='搜索：'+(cfg.search?'已配置':'未配置')+' · 模型：'+(cfg.model?'已配置':'未配置');
  $('clear-search').disabled=!cfg.search;$('clear-model').disabled=!cfg.model;
}
function showConfig(){
  updateConfig();
  if(!$('dialog').open)$('dialog').showModal();
  if(pageWasOpen)void api['reader-cover'](true).catch(()=>{});
}
async function openSource(url,id){
  const t=active;stow();
  t.origin={round:t.current,scroll:window.scrollY,id};
  try{await api.open(url);}catch{if(t===active){t.origin=null;flash('不能打开这个网址。');}}
}
function markPage(){
  const p=active.page, marked=!!p&&pages.has(p.url);
  $('save-page').setAttribute('aria-pressed',String(marked));
  $('save-page').title=marked?'移除网页收藏':'收藏网页';
  $('save-page').setAttribute('aria-label',$('save-page').title);
  $('save-page').disabled=!favoriteReady||favoriteWriting||!p||p.status!=='ready'||!canBookmark(p.url);
}
api.onPage(state=>{
  if(state.tab!==active.id)return;
  const t=active, was=pageWasOpen&&readingTab===t.id, prev=t.origin;
  if(state.url){
    t.page=state;
    if(state.open&&state.status==='ready'&&state.visit){
      if(state.visit!==t.visit){t.visit=state.visit;if(state.historyEpoch===historyEpoch)record('page',state.url,state.title||state.url);}
      else if(state.title){
        const hit=history.find(h=>h.kind==='page'&&h.key===state.url);
        if(hit&&hit.title!==state.title){hit.title=state.title;if(menu==='history')paintHistory();}
      }
    }
  }
  pageWasOpen=state.open;readingTab=state.open?t.id:undefined;
  document.body.classList.toggle('viewing',state.open);$('reader').hidden=!state.open;
  $('weburl').textContent=state.url||'';$('weburl').title=state.url||'';
  $('reader-state').textContent=state.submissionBlocked
    ?state.url?'这里是只读预览，未提交表单。可在系统浏览器打开原文。':'这里是只读预览，未提交表单。'
    :state.error?'网页加载失败':state.status==='loading'?'正在打开…':'';
  $('reader').classList.toggle('submission-blocked',!!state.submissionBlocked);
  $('open-system-readonly').hidden=!state.submissionBlocked||!state.url;
  $('open-system').hidden=!!state.submissionBlocked&&!state.url;
  $('prev-web').disabled=!state.back;$('next-web').disabled=!state.forward;
  $('pageerror').hidden=!state.open||!state.error;
  if(!state.error||!was){$('system-status').hidden=true;$('system-status').textContent='';}
  if(!was&&state.open)window.scrollTo(0,0);
  if(was&&!state.open&&prev){
    t.origin=null;
    requestAnimationFrame(()=>{
      if(t===active&&prev.round===active.current&&!pageWasOpen){
        window.scrollTo(0,prev.scroll);
        if(document.activeElement!==$('query'))document.getElementById(prev.id)?.focus({preventScroll:true});
      }
    });
  }
  renderBar();markPage();
});
api.onFocus(()=>requestAnimationFrame(()=>{$('query').focus();$('query').select();}));
const favoriteLoad=api['favorites-read']({saved:[...legacySaved],pages:[...legacyPages]}).then(value=>{applyFavorites(value);favoriteReady=true;})
  .catch(()=>{favoriteWarning=true;favoriteNotice('收藏未能读取，原记录未覆盖。');})
  .finally(()=>{paintSaved();markPage();});
const ready=Promise.all([api.config(),api['workspace-read']().catch(()=>({warning:true})),favoriteLoad]).then(async ([c,stored])=>{
  cfg=c;$('sample').hidden=!c.sample;restoreWorkspace(stored);
  renderTabs();activeView();
  const t=active,n=here();
  await api['reader-select'](t.id);
  workspaceReady=true;$('query').disabled=false;$('add').disabled=false;$('query').focus();
  if(n)requestAnimationFrame(()=>{if(t===active&&n===here()&&!pageWasOpen)window.scrollTo(0,n.scroll);});
}).catch(()=>{flash('未能连接 Grid 搜索。');});
$('query').oninput=()=>{++pendingIntent;setTopDraft(active,$('query').value);showSend();scheduleWorkspace();};
$('edit-term').oninput=()=>{
  const n=here();if(!n)return;
  n.branchDraft=$('edit-term').value||undefined;
  renderManual();scheduleWorkspace();
};
window.addEventListener('scroll',()=>{if(!pageWasOpen&&here())scheduleWorkspace();},{passive:true});
const composing=new WeakSet(),imeEnter=new WeakSet();
for(const field of [$('query'),$('edit-term')]){
  field.addEventListener('compositionstart',()=>composing.add(field));
  field.addEventListener('compositionend',()=>composing.delete(field));
  field.addEventListener('keydown',e=>{
    if(e.key==='Enter'&&(composing.has(field)||e.isComposing||e.keyCode===229)){
      imeEnter.add(field);setTimeout(()=>imeEnter.delete(field),0);
    }
  });
}
const composingSubmission=field=>composing.has(field)||imeEnter.has(field);
$('command').onsubmit=async e=>{
  e.preventDefault();const t=active,v=$('query').value,g=++pendingIntent;
  if(!v.trim()||composingSubmission($('query')))return;
  try{
    await ready;
    const r=await api.intent(v);
    if(t!==active||g!==pendingIntent)return;
    if(r.kind==='url')await openSource(r.url,'query');
    else if(t.root&&t.root.query!==compact(r.query)){
      if([...compact(r.query)].length>128){flash('检索词最多 128 字。');return;}
      const next=makeTab();
      if(!next)return;
      setTopDraft(t,here()?.query||t.root.query);
      // Reader selection is independent of Search. Start the user's explicit
      // request now, before the new tab can receive a different draft.
      void activate(next,false);
      if(next===active&&!next.root)newRound(next,r.query,null);
    }else{
      // Submitting a query consumes that input, but does not discard other rounds' drafts.
      if([...compact(r.query)].length>128){flash('检索词最多 128 字。');return;}
      if(here())setTopDraft(t,here().query);
      newRound(t,r.query,null);
    }
  }catch{if(t===active&&g===pendingIntent)flash('请输入可打开的网址或一个检索问题。');}
};
$('toggle').onclick=()=>{const open=$('routes').inert;showDock(open);if(!open)closeEdit();};
$('manual').onclick=e=>edit('',e.currentTarget);
$('cancel').onclick=()=>{
  const n=here();if(n)n.branchDraft=undefined;
  closeEdit(true);renderManual();scheduleWorkspace();
};
$('edit-form').onsubmit=e=>{
  e.preventDefault();const n=here();
  if(!n||composingSubmission($('edit-term')))return;
  if(newRound(active,$('edit-term').value,n)){
    n.branchDraft=undefined;scheduleWorkspace();
  }
};
$('up').onclick=()=>{const p=active.rounds.get(here()?.parent);if(p)change(active,p);};
$('retry').onclick=()=>{if(here())void fetchRound(active,here());};
$('stop').onclick=()=>{if(here())stop(active,here());};
$('add').onclick=()=>addTab();
$('webback').onclick=()=>void api.back();
$('prev-web').onclick=()=>void api['reader-move']('back');
$('next-web').onclick=()=>void api['reader-move']('forward');
$('reload-web').onclick=$('retry-page').onclick=()=>void api['reader-move']('reload');
$('open-system').onclick=async()=>{
  try{await api['open-system']();}
  catch{$('system-status').hidden=false;$('system-status').textContent='没能启动系统浏览器。';}
};
$('open-system-readonly').onclick=async()=>{
  try{await api['open-system']();}
  catch{$('reader-state').textContent='表单未提交，也没能启动系统浏览器。';}
};
$('save-page').onclick=()=>{
  const p=active.page;if(p?.status!=='ready'||!canBookmark(p.url))return;
  const next=new Map(pages);
  if(next.has(p.url))next.delete(p.url);
  else if(next.size<100)next.set(p.url,(p.title||p.url).slice(0,170));
  else{favoriteNotice('最多可收藏 100 个网页。');return;}
  void writeFavorites(saved,next);
};
async function openSaved(q){
  const intent=++pendingIntent;
  await ready;
  if(!workspaceReady||intent!==pendingIntent)return;
  const found=tabs.find(t=>t.current&&t.rounds.get(t.current)?.query===q)||tabs.find(t=>[...t.rounds.values()].some(n=>n.query===q));
  if(found){
    await activate(found);
    if(found!==active)return;
    popup(null);
    if(pageWasOpen)await api.back();
    if(found!==active||here()?.query===q)return;
    const match=[...found.rounds.values()].find(n=>n.query===q);
    if(match)change(found,match);
    return;
  }
  const t=makeTab();if(!t)return;
  void activate(t,false);
  if(t===active)newRound(t,q,null);
}
async function openVisit(url){
  const t=makeTab();if(!t)return;
  await activate(t,false);
  if(t===active)await openSource(url,'query');
}
function entry(kind,title,fn){
  const b=button('',fn,'menu-row entry');
  const type=document.createElement('small'), name=document.createElement('span');
  type.textContent=kind==='page'?'网页':'检索';name.textContent=title;
  b.append(type,name);return b;
}
function paintSaved(){
  const row=(kind,key,title,open)=>{
    const wrap=document.createElement('div');wrap.className='record-row';
    const remove=button('移除',()=>{
      const nextSaved=new Set(saved),nextPages=new Map(pages);
      if(kind==='page')nextPages.delete(key);else nextSaved.delete(key);
      const index=[...$('saved-list').children].indexOf(wrap);
      void writeFavorites(nextSaved,nextPages,()=>$('saved-list').children[index]?.querySelector('.record-action'));
    },'record-action');
    remove.disabled=!favoriteReady||favoriteWriting;
    remove.setAttribute('aria-label','移除收藏：'+title);
    wrap.append(entry(kind,title,open),remove);return wrap;
  };
  const items=[...saved].map(q=>row('query',q,q,()=>void openSaved(q)));
  for(const [url,title] of pages)items.push(row('page',url,title,()=>void openVisit(url)));
  if(!items.length){const p=document.createElement('p');p.className='empty-favorite';p.textContent=favoriteWarning?'收藏暂不可用。':favoriteReady?'还没有收藏。':'正在读取收藏…';items.push(p);}
  $('saved-list').replaceChildren(...items);renderBar();
}
function paintHistory(){
  const items=history.map(h=>entry(h.kind,h.title,()=>void(h.kind==='page'?openVisit(h.key):openSaved(h.key))));
  if(!items.length){const p=document.createElement('p');p.className='empty-favorite';p.textContent='本次还没有访问记录。';items.push(p);}
  $('history-list').replaceChildren(...items);
  $('closed-section').hidden=!closedTabs.length;
  $('closed-list').replaceChildren(...closedTabs.map(t=>{
    const title=t.rounds.find(n=>n.id===t.root)?.query||'未提交的草稿';
    const row=document.createElement('div');row.className='record-row';
    const reopen=entry('query',title,()=>void reopenClosed(t));
    reopen.querySelector('small').textContent=t.root?'探索':'草稿';
    const remove=button('删除',()=>void forgetClosed(t),'record-action');
    remove.setAttribute('aria-label','删除已关闭记录：'+title);
    row.append(reopen,remove);return row;
  }));
}
$('favorites').onclick=()=>{paintSaved();popup(menu==='favorites'?null:'favorites');};
$('history').onclick=()=>{paintHistory();popup(menu==='history'?null:'history');};
$('settings').onclick=()=>popup(menu==='settings'?null:'settings');
$('clear-history').onclick=()=>{++historyEpoch;history.length=0;paintHistory();void api['history-clear'](historyEpoch).catch(()=>{});};
$('save').onclick=()=>{
  const q=here()?.query;if(!q)return;
  const next=new Set(saved);
  if(next.has(q))next.delete(q);else if(next.size<100)next.add(q);else {favoriteNotice('最多可收藏 100 个问题。');return;}
  void writeFavorites(next,pages);
};
$('reduce').onchange=e=>{reduced=e.target.checked;applyMotion();prefs();};
$('connection').onclick=()=>{popup(null);showConfig();};
$('cancel-settings').onclick=()=>$('dialog').close();
$('dialog').addEventListener('close',()=>{
  $('search-key').value='';$('model-key').value='';
  if(pageWasOpen)void api['reader-cover'](false).catch(()=>{});
});
for(const field of ['search','model']){
  $('clear-'+field).onclick=async()=>{try{cfg=await api['clear-key'](field);$(field+'-key').value='';updateConfig();}catch{$('cfg-status').textContent='没能断开服务。';}};
}

$('config').onsubmit=async e=>{
  e.preventDefault();const s=$('search-key'),m=$('model-key');
  try{cfg=await api.keys(s.value,m.value);$('dialog').close();}
  catch{$('cfg-status').textContent='密钥格式无效。';}
};
$('workspace-retry').onclick=()=>{if(recoveryFor)void remove(recoveryFor);else void flushWorkspace();};
async function copyRecoveryDraft(draft){
  if(!draft){$('workspace-inline-status').textContent='这个标签没有可复制的输入草稿。';return;}
  try{await api['workspace-copy-draft'](draft);$('workspace-inline-status').textContent='已复制输入草稿到剪贴板。';}
  catch{$('workspace-inline-status').textContent='复制失败，请手动复制输入框里的文字。';}
}
$('workspace-copy').onclick=()=>void copyRecoveryDraft((recoveryFor||active).draft);
$('workspace-copy-branch').onclick=()=>{
  const tab=recoveryFor||active;
  void copyRecoveryDraft(tab.rounds.get(tab.current)?.branchDraft);
};
$('reset-workspace').onclick=()=>{if(movingTab)return;popup(null);if(!$('reset-confirm').open)$('reset-confirm').showModal();if(pageWasOpen)void api['reader-cover'](true).catch(()=>{});};
$('reset-cancel').onclick=()=>$('reset-confirm').close();
$('reset-confirm').addEventListener('close',()=>{if(pageWasOpen)void api['reader-cover'](false).catch(()=>{});});
$('reset-submit').onclick=async()=>{
  if(!workspaceReady||workspaceResetting||movingTab)return;
  $('reset-submit').disabled=true;workspaceResetting=true;clearTimeout(saveTimer);
  try{
    await writes;await api['workspace-clear']();
    const old=tabs;for(const t of old){clear(t);void api['reader-close'](t.id).catch(()=>{});}
    const t=blank();tabs=[t];await activate(t,false);
    lastWorkspace='';closedTabs=[];recoveryFor=null;workspaceBlocked=false;workspaceNotice('');
    $('reset-confirm').close();$('query').focus();
    flash('已清除本机探索记录，收藏和本次访问仍保留。');
  }catch{$('reset-status').textContent='清除未完成，请重试。';}
  finally{workspaceResetting=false;$('reset-submit').disabled=false;}
};
document.addEventListener('pointerdown',e=>{if(!e.target.closest('#favorites,#history,#settings,.bar-menu'))popup(null);});
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!$('dialog').open){
    if(menu){e.preventDefault();const b=$(menu);popup(null);b.focus();}
    else if(!$('routes').inert){e.preventDefault();if(!$('edit-form').hidden)closeEdit(true);else{showDock(false);$('toggle').focus({preventScroll:true});}}
  }
  if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='l'&&!pageWasOpen&&!$('dialog').open){e.preventDefault();$('query').focus();$('query').select();}
});
applyMotion();renderTabs();activeView();
