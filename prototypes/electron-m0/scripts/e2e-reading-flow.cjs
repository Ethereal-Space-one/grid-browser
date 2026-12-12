// Production shell + native WebContentsView + isolated synthetic provider. No user data or live calls.
const {app,BrowserWindow,webContents,session,nativeTheme}=require('electron');
const {mkdtempSync,mkdirSync,writeFileSync}=require('node:fs');const path=require('node:path');const {tmpdir}=require('node:os');const assert=require('node:assert/strict');
app.setPath('userData',mkdtempSync(path.join(tmpdir(),'grid-reading-flow-')));process.env.DEEPSEEK_API_KEY='synthetic-reading-flow-key';delete process.env.DeepSeek_ApiKeyN;
const out=path.join(__dirname,'../.local');mkdirSync(out,{recursive:true});const report=[],calls=[];
const facts='长时间阅读需要考虑文字清晰度、环境光和观看距离。屏幕尺寸不能单独决定阅读舒适度。';
let held,fail=false;const json=v=>new Response(JSON.stringify(v),{headers:{'Content-Type':'application/json'}});
global.fetch=async(url,options)=>{const body=JSON.parse(options.body);calls.push({url,body,signal:options.signal});
 if(url.endsWith('/search'))return json({results:['怎样选择适合长时间阅读的显示器','屏幕、距离与文字清晰度','工作空间中的环境光'].map((title,i)=>({title,url:'https://example.com/reading/'+i,snippet:facts}))});
 if(url.endsWith('/fetch')){if(fail)throw new Error('合成公开正文暂不可用');return json({title:'怎样选择适合长时间阅读的显示器',content:facts});}
 if(held)return held.promise;
 return json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({text:'先从文字清晰度、环境光和观看距离判断，再选择适合自己的屏幕。',insufficient:false,citations:[{source:1,quote:'屏幕尺寸不能单独决定阅读舒适度。'}]})}}]});};
app.on('web-contents-created',(_event,web)=>{web.on('console-message',event=>{if(event.level==='error')console.error('renderer',event.message);});web.on('preload-error',(_event,_path,error)=>console.error('preload',error.message));});
require('../dist/main.js');let stage='startup';const deadline=setTimeout(()=>{console.error('reading-flow timeout: '+stage);app.exit(1);},90000);
const pause=()=>new Promise(r=>setTimeout(r,35));async function until(fn,label='state'){for(let i=0;i<220;i++){if(await fn())return;await pause();}throw new Error(label+' timeout');}
app.whenReady().then(async()=>{const win=BrowserWindow.getAllWindows()[0],ui=c=>win.webContents.executeJavaScript(c),state=()=>ui('window.grid.state()');
 const paint=()=>ui('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
 const click=id=>ui(`document.getElementById(${JSON.stringify(id)}).click()`);
 // Use Electron input events, not DOM click(): a hidden, disabled, covered or
 // incorrectly focused launcher must not pass this user-facing path.
 const clickChrome=async id=>{
  const point=await ui(`(()=>{const e=document.getElementById(${JSON.stringify(id)}),r=e.getBoundingClientRect(),x=Math.floor(r.x+r.width/2),y=Math.floor(r.y+r.height/2);return r.width>0&&r.height>0&&e.contains(document.elementFromPoint(x,y))?{x,y}:null})()`);
  assert.ok(point,'visible hit target: '+id);win.focus();win.webContents.focus();
  win.webContents.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,...point});
  win.webContents.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,...point});
 };
 const pressEnter=()=>{const wc=win.webContents;
  wc.sendInputEvent({type:'keyDown',keyCode:'Enter'});wc.sendInputEvent({type:'char',keyCode:'\r'});wc.sendInputEvent({type:'keyUp',keyCode:'Enter'});
 };
 const chromeFocus=id=>ui(`document.hasFocus() && document.activeElement?.id===${JSON.stringify(id)}`);
 const snap=async name=>{await paint();await pause();writeFileSync(path.join(out,name+'.png'),(await win.capturePage()).toPNG());};
 const map=()=>webContents.getAllWebContents().find(w=>w.getURL().endsWith('/renderer/map.html'));
 const native=()=>webContents.getAllWebContents().find(w=>w.getURL().startsWith('https://example.com/'));
 const viewFor=web=>win.contentView.children.find(v=>v.webContents===web);
 const command=async(kind,value,nodeId)=>{await map().executeJavaScript(`(async()=>{const s=await window.gridMap.state();return window.gridMap.command({ownerId:s.ownerId,entryId:s.entryId,kind:${JSON.stringify(kind)},value:${JSON.stringify(value)},nodeId:${JSON.stringify(nodeId)}});})()`);await paint();};
 const modelCount=()=>calls.filter(c=>c.url.endsWith('/chat/completions')).length;
 const saved=label=>{report.push(label);console.log(label);};
 const answer=()=>json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({text:'先核对阅读环境和文字清晰度。',insufficient:false,citations:[{source:1,quote:'屏幕尺寸不能单独决定阅读舒适度。'}]})}}]});
 const hold=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};};
 try{
  await until(()=>ui('Boolean(window.grid && window.gridFlushDrafts)'));nativeTheme.themeSource='light';
  session.fromPartition('persist:grid-m0').protocol.handle('https',req=>new Response(`<!doctype html><meta charset="utf-8"><title>怎样选择适合长时间阅读的显示器</title><style>body{margin:0;background:#fbfaf7;color:#24282b;font:16px/1.9 system-ui}main{max-width:700px;margin:70px auto;padding:0 40px}small{color:#6b726e}h1{font-size:36px;line-height:1.4;font-weight:550}p{color:#5a6261}input{font:inherit;padding:8px;border:1px solid #aaa}section{padding-top:50px}</style><main><small>READING NOTES / 04</small><h1>让屏幕适应你的阅读，<br>而不是反过来。</h1><p>${facts}</p><label>阅读笔记 <input id="note" value="" /></label><p><a href="https://example.com/next">继续看：环境光与阅读</a></p>${Array.from({length:18},(_,i)=>`<section><h2>${i+1}. 阅读空间</h2><p>${facts}</p></section>`).join('')}</main>`,{headers:{'Content-Type':'text/html'}}));
  stage='results';await ui('window.grid.submit("适合长时间阅读的显示器",{scene:"professional",contextual:true})');await paint();
  assert.equal(await ui('document.querySelectorAll("#result-list .result-title a").length'),3);await snap('reading-flow-results');
  await ui('document.querySelector(".result-title a").click()');await until(async()=>Boolean((await state()).agent?.page),'page stable');await paint();
  const first=await state(),nativeWeb=native();assert.equal(first.mode,'page');assert.equal(nativeWeb.getURL(),'https://example.com/reading/0');
  await nativeWeb.executeJavaScript('document.querySelector("#note").value="DO_NOT_SEND_PRIVATE";scrollTo(0,240)');const webState=()=>nativeWeb.executeJavaScript('({note:document.querySelector("#note").value,scroll:scrollY})');const initial=await webState();assert.equal(initial.scroll,240,'fixture is scrolled before summary');
  saved('result-title-opens-native-page');
  await until(()=>Boolean(map()));await command('open');assert.equal((await state()).pathMapOpen,true);
  stage='summary';const count=first.path.nodes.length;held=hold();const summaryCalls=modelCount();await clickChrome('summarize-page');
  // Renderer animation frames don't wait for the native view's async resize.
  const summaryLayout=async busy=>{
   const layout=await ui(`(()=>{const panel=document.querySelector('#page-summary');return !panel.hidden && panel.getAttribute('aria-busy')===${JSON.stringify(String(busy))} ? document.querySelector('#browser-chrome').getBoundingClientRect().bottom : null})()`);
   return layout!==null && viewFor(nativeWeb)?.getBounds().y===Math.ceil(layout*win.webContents.getZoomFactor());
  };
  await until(async()=>modelCount()>summaryCalls&&await summaryLayout(true),'pending summary native layout');
  assert.ok(await chromeFocus('page-summary-close'),'opening puts keyboard focus in the panel');
  const summaryBounds=viewFor(nativeWeb).getBounds();const pendingSummary=held;held=undefined;pendingSummary.resolve(answer());
  await until(async()=>Boolean((await state()).summary?.searchId.startsWith('page:'))&&await summaryLayout(false),'completed summary native layout');
  assert.deepEqual(viewFor(nativeWeb).getBounds(),summaryBounds,'completing summary does not move the website');
  assert.equal((await state()).pathMapOpen,true,'summary preserves the user-opened map');assert.equal((await state()).path.nodes.length,count);assert.deepEqual(await webState(),initial);assert.ok(!JSON.stringify(calls).includes('DO_NOT_SEND_PRIVATE'));await snap('reading-flow-summary');saved('explicit-page-summary-preserves-document-input-and-scroll-public-text-only');
  const evidenceBounds=viewFor(nativeWeb).getBounds();await ui('document.querySelector(".page-summary-evidence").open=true');await paint();assert.equal(await ui('document.querySelector("#page-summary-citations blockquote").textContent'),'屏幕尺寸不能单独决定阅读舒适度。');assert.deepEqual(viewFor(nativeWeb).getBounds(),evidenceBounds,'opening excerpt never expands page summary');await ui('document.querySelector(".page-source-details").open=true');await paint();assert.deepEqual(viewFor(nativeWeb).getBounds(),evidenceBounds,'opening provenance stays within summary budget');
  // Completing an answer must not steal focus; Enter activates the actual focused close button.
  assert.ok(await chromeFocus('page-summary-close'));pressEnter();
  await until(async()=>await ui('document.querySelector("#page-summary").hidden')&&await chromeFocus('summarize-page')&&
   viewFor(nativeWeb)?.getBounds().y===Math.ceil(await ui('document.querySelector("#browser-chrome").getBoundingClientRect().bottom')*win.webContents.getZoomFactor()),'collapse returns launcher focus and native viewport');
  assert.equal(native(),nativeWeb);assert.equal(nativeWeb.getURL(),first.value);assert.deepEqual(await webState(),initial);
  saved('closing-summary-restores-launcher-keyboard-focus-same-document-input-and-scroll');
  await click('ask-page');await until(async()=>Boolean((await state()).companion));await paint();
  assert.equal((await state()).pathMapOpen,true,'question preserves the user-opened map');assert.equal(win.contentView.children.some(v=>v.webContents===nativeWeb),true);assert.deepEqual(await webState(),initial);
  await ui('document.querySelector("#question-input").value="哪些条件需要一起考虑？";document.querySelector("#question-form").requestSubmit()');await until(async()=>Boolean((await state()).question?.answer));await paint();
  assert.deepEqual(await webState(),initial);assert.ok(await ui('document.querySelector("#page-summary").hidden'));await snap('reading-flow-question');saved('question-companion-retains-native-page-and-versioned-evidence');
  stage='map';await until(()=>Boolean(map())); const before=viewFor(nativeWeb).getBounds();await command('open');stage='map-open';await until(()=>map().executeJavaScript('document.body.dataset.open==="true"'));await paint();
  assert.deepEqual(viewFor(nativeWeb).getBounds(),before);assert.ok(win.contentView.children.at(-1).webContents===map());
  const live=await state();const questionId=live.entryId;stage='map-remove';await command('remove',undefined,questionId);assert.equal((await state()).path.currentRemoved,true);assert.deepEqual(await webState(),initial);stage='map-undo';await command('undo');assert.ok((await state()).path.nodes.some(n=>n.id===questionId));
  await map().executeJavaScript('document.querySelector("#chain").click()');assert.equal(await map().executeJavaScript('document.querySelector("#chains").hidden'),false);await map().executeJavaScript('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))');assert.equal(await map().executeJavaScript('document.querySelector("#chains").hidden'),true);
  await command('orientation','vertical');assert.deepEqual(viewFor(nativeWeb).getBounds(),before);await command('orientation','horizontal');await snap('reading-flow-map');saved('floating-map-no-page-resize-node-removal-undo-orientation-selector-escape');
  const keyboardEntry=(await state()).entryId;
  await map().executeJavaScript('(()=>{const first=document.querySelector(".node-open");first.focus();first.dispatchEvent(new KeyboardEvent("keydown",{key:"End",bubbles:true}));})()');
  assert.equal(await map().executeJavaScript('document.activeElement===Array.from(document.querySelectorAll(".node-open")).at(-1)'),true);assert.equal((await state()).entryId,keyboardEntry,'arrow/Home/End focus does not navigate');
  await command('close');await until(()=>map().executeJavaScript('innerHeight===60'),'collapsed map viewport');await command('open');await until(()=>map().executeJavaScript('innerHeight===220'),'compact map viewport');await command('density','expanded');await until(()=>map().executeJavaScript('innerHeight===310'),'expanded map viewport');await command('density','compact');await until(()=>map().executeJavaScript('innerHeight===220'),'compact map viewport restored');await command('close');await click('companion-close');await until(async()=>(await state()).mode==='page');assert.deepEqual(await webState(),initial);
  stage='page navigation while asking';await click('ask-page');await until(async()=>Boolean((await state()).companion));await nativeWeb.executeJavaScript('document.querySelector("a").click()');await until(async()=>(await state()).mode==='page'&&(await state()).value==='https://example.com/next'&&!(await state()).pageRecovery);saved('real-page-link-navigation-closes-old-companion-without-stale-answer');
  stage='summary failure and cancellation';fail=true;await click('summarize-page');await until(async()=>(await state()).issue?.kind==='summary');assert.equal((await state()).mode,'page');assert.ok(win.contentView.children.includes(viewFor(nativeWeb)));fail=false;held=hold();const priorModels=modelCount();await click('summarize-page');await until(()=>modelCount()>priorModels);const late=held;held=undefined;await click('page-summary-stop');await until(async()=>!(await state()).pending);late.resolve(answer());await pause();let cancelled=await state();assert.notEqual(cancelled.summary?.searchId,'page:'+cancelled.entryId);assert.equal(cancelled.mode,'page');await click('summarize-page');await until(async()=>{const s=await state();return s.summary?.searchId==='page:'+s.entryId;});await click('page-summary-close');saved('failed-and-cancelled-page-summary-retains-webpage-and-late-answer-cannot-return');
  stage='branch and tab';await command('open');const current=await state(),searchNode=current.path.nodes.find(n=>n.kind==='search');const nodes=current.path.nodes.length;
  await map().executeJavaScript(`document.getElementById('continue-'+${JSON.stringify(searchNode.id)}).click()`);assert.equal((await state()).path.nodes.length,nodes,'continue opens a draft only');
  await map().executeJavaScript('(()=>{const input=document.getElementById("continue-input");input.value="中文输入中的草稿";input.dispatchEvent(new CompositionEvent("compositionstart",{bubbles:true}));document.getElementById("continue-form").requestSubmit();})()');await pause();assert.equal((await state()).path.nodes.length,nodes,'IME confirmation must not submit');await map().executeJavaScript('document.getElementById("continue-input").dispatchEvent(new CompositionEvent("compositionend",{bubbles:true}))');
  await command('continue','另一种阅读场景',searchNode.id);const branch=await state();assert.equal(branch.pathMapOpen,true,'continue preserves the user-opened map');assert.equal(branch.mode,'results');assert.ok(branch.path.nodes.some(n=>n.id===current.entryId));assert.equal(branch.path.nodes.find(n=>n.id===branch.entryId).parentId,searchNode.id);
  const firstOwner=branch.ownerId;await command('open');await command('draft','还没有提交的分支',branch.entryId);await command('orientation','vertical');await command('density','expanded');await command('new');await ui('window.grid.submit("第二条探索",{contextual:false})');const second=await state();assert.notEqual(second.path.id,branch.path.id);
  await command('open');await command('select',firstOwner);assert.equal((await state()).entryId,branch.entryId);const resumed=await map().executeJavaScript('window.gridMap.state()');assert.equal(resumed.draft,'还没有提交的分支');assert.equal(resumed.orientation,'vertical');assert.equal(resumed.density,'expanded');assert.equal(resumed.open,true);saved('branch-on-submit-keeps-forward-paths-exploration-switch-restores-map-and-draft');
  stage='layout';await command('close');await ui(`(async()=>{const s=await window.grid.state();await window.grid.jump(${JSON.stringify(current.entryId)},s.ownerId,s.entryId)})()`);await until(async()=>!(await state()).pageRecovery);await paint();
  // A hidden NativeViewport deliberately retains its previous bounds while
  // insertCSS is pending. Renderer paints and height > 0 do not acknowledge it.
  await until(()=>Boolean(viewFor(nativeWeb)&&viewFor(map())),'layout views attached');
  const generations={page:0,map:0};
  const mapViewport=()=>map().executeJavaScript('({width:innerWidth,height:innerHeight,open:document.body.dataset.open})');
  viewFor(nativeWeb).on('bounds-changed',()=>generations.page++);
  viewFor(map()).on('bounds-changed',()=>generations.map++);
  for(const theme of ['light','dark']){
   nativeTheme.themeSource=theme;
   for(const width of [720,1000,1280]){
    win.setContentSize(width,820);await paint();
    let last,viewport;
    const trace=async()=>{
     const {layoutId}=await state(),page=viewFor(nativeWeb),dock=viewFor(map());
     const sample=JSON.stringify({theme,width,content:win.getContentBounds(),layoutId,generations,
      visible:page?.getVisible(),page:page?.getBounds(),mapVisible:dock?.getVisible(),map:dock?.getBounds(),viewport});
     if(last!==sample){console.log('layout-sample',sample);last=sample;}
    };
    await until(async()=>{
     await trace();
     const page=viewFor(nativeWeb),b=page?.getBounds(),[w,h]=win.getContentSize();
     return w===width&&page?.getVisible()&&b.height>0&&b.x+b.width===w&&b.y+b.height===h&&Boolean(viewFor(map()));
    },'visible native page at current content size');
    await command('open');await paint();
    await until(async()=>{
     viewport=await mapViewport();
     await trace();
     const m=viewFor(map())?.getBounds();
     return m&&viewport.open==='true'&&viewport.width===m.width&&viewport.height===m.height;
    },'open map renderer at native size');
    assert.ok(await map().executeJavaScript('Array.from(document.querySelectorAll("header button:not([hidden])")).every(b=>{const r=b.getBoundingClientRect();return r.width>0&&r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight})'),'native map controls fit viewport');
    viewport=await mapViewport();
    const page=viewFor(nativeWeb),dock=viewFor(map()),[w,h]=win.getContentSize();
    const b=page.getBounds(),m=dock.getBounds();
    assert.equal(w,width,'requested width reached after opening');
    assert.ok(page.getVisible()&&dock.getVisible(),'website and native map are visible');
    assert.ok(b.x>=0&&b.y>=0&&b.width>0&&b.height>0&&m.width>0&&m.height>0,'positive on-screen bounds');
    assert.ok(b.x+b.width===w&&b.y+b.height===h,'page still fills the content area');
    assert.ok(viewport.open==='true'&&viewport.width===m.width&&viewport.height===m.height,'map viewport still matches native bounds');
    assert.ok(b.x+b.width<=width&&b.y+b.height<=820);
    assert.ok(m.x>=b.x&&m.x+m.width<=b.x+b.width&&m.y>=b.y&&m.y+m.height<=820);
    assert.ok(m.y+m.height<=b.y+b.height,'map fits the actual page even on a height-limited desktop');
    assert.ok(await ui('document.documentElement.scrollWidth<=innerWidth+1'));
   }
  }
  win.setContentSize(1280,820);nativeTheme.themeSource='light';await command('orientation','horizontal');await paint();await snap('reading-flow-final');saved('light-dark-and-window-sizes-native-bounds');
  stage='narrow sidebar';win.setContentSize(720,820);await ui('delete document.body.dataset.sidebar');await paint();
  assert.equal(await ui('document.querySelector("#exploration-sidebar").getBoundingClientRect().width'),0);await click('sidebar-toggle');await until(()=>ui('document.querySelector("#exploration-sidebar").getBoundingClientRect().width>0'));
  await click('sidebar-toggle');await until(()=>ui('document.querySelector("#exploration-sidebar").getBoundingClientRect().width===0'));
  const narrowPage=await webState();await click('ask-page');await until(async()=>Boolean((await state()).companion));await click('sidebar-toggle');await until(async()=>(await state()).mode==='page');await paint();assert.ok(await ui('document.querySelector("#exploration-sidebar").getBoundingClientRect().width>0'));assert.deepEqual(await webState(),narrowPage);
  win.setContentSize(1280,820);await command('open');await paint();saved('narrow-sidebar-opens-on-first-click-and-keeps-native-document');
  // macOS hide/show notifications were unavailable during the locked-desktop
  // run. Leave native hide/minimize/resume to the manual acceptance record.
  stage='zoom';win.webContents.setZoomFactor(1.5);await paint();await until(()=>Boolean(viewFor(map())));const zoomed=viewFor(map()).getBounds();assert.ok(zoomed.y>=await ui('document.querySelector("#browser-chrome").getBoundingClientRect().bottom*1.5'));win.webContents.setZoomFactor(1);await paint();saved('zoom-keeps-native-map-below-browser-controls');
  stage='authority';const web=native();assert.equal(await web.executeJavaScript('typeof window.gridMap+":"+typeof window.grid'),'undefined:undefined');
  await assert.rejects(ui('window.gridMap?.command({kind:"new"}) || Promise.reject(new Error("no map bridge"))'));
  await assert.rejects(map().executeJavaScript('window.gridMap.command({ownerId:"old",entryId:"old",kind:"new"})'));saved('overlay-dedicated-preload-owner-checks-no-website-bridge');
  writeFileSync(path.join(out,'reading-flow-e2e-report.json'),JSON.stringify({status:'passed',report,scope:'real Electron with synthetic Search/Fetch/Model; no live-model-quality claim'},null,2));console.log(JSON.stringify({status:'passed',groups:report.length}));
 }catch(e){process.exitCode=1;console.error(JSON.stringify({status:'failed',stage,error:e.stack,chrome:await ui('({focus:document.activeElement?.id,hasFocus:document.hasFocus(),summaryHidden:document.querySelector("#page-summary").hidden,chromeBottom:document.querySelector("#browser-chrome").getBoundingClientRect().bottom})'),nativeBounds:native()&&viewFor(native())?.getBounds(),map:map()&&{bounds:viewFor(map())?.getBounds(),view:await map().executeJavaScript('({width:innerWidth,height:innerHeight,open:document.body.dataset.open})')},state:(await state()).pathMapOpen}));await snap('reading-flow-failure').catch(()=>{});}
 finally{clearTimeout(deadline);if(!process.exitCode && process.argv.includes('--keep-open')){console.log('检查完成，保留合成测试窗口供视觉核对。');return;}for(const w of BrowserWindow.getAllWindows())if(!w.isDestroyed())w.close();app.quit();}
});app.once('will-quit',()=>{if(process.exitCode)app.exit(Number(process.exitCode));});
