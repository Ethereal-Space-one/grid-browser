// Test harness only. Run in a separate real Electron process per phase; no provider or normal profile.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, screen } = require('electron');
const profile = process.env.GRID_RACE_PROFILE, phase = process.env.GRID_RACE_PHASE;
assert.ok(profile && ['control','candidate','restore'].includes(phase));
assert.equal(path.dirname(profile), require('node:os').tmpdir().replace(/\/$/, ''));
assert.match(path.basename(profile), /^grid-race-[a-zA-Z0-9]{6}$/);
app.setPath('userData',profile);
app.setPath('sessionData',profile);
delete process.env.DEEPSEEK_API_KEY;
delete process.env.DeepSeek_ApiKeyN;
let network = 0;
global.fetch = async () => { network++; throw new Error('No network expected'); };
const old = 'first draft / 1001', fresh = 'second draft / 1002';
const marker = path.join(profile,'test-expected.json');
const { TaskRepository } = require(process.env.GRID_STAGED_DIST + '/storage/task-repository.js');
const { BrowsingSession } = require(process.env.GRID_STAGED_DIST + '/application/browsing-session.js');
const { WindowHost } = require(process.env.GRID_STAGED_DIST + '/browser/window-registry.js');
let armed = false, writing = false, refuse = false, injections = 0, result, tab, target;
let resume;
const gate = new Promise(resolve => { resume = resolve; });
// Keep the real repository, its error handling and all writes. Only order the
// race at the repository's existing checkpoint and fault one export operation.
const load = TaskRepository.prototype.load;
TaskRepository.prototype.load = function(...args) {
  assert.equal(this.directory,path.join(profile,'tasks-v1'));
  this.options.checkpoint = async point => {
    if (point !== 'before-manifest' || !armed || writing) return;
    assert.equal(currentDraft(this.get(target)), old);
    writing = true;
    await gate;
  };
  return load.apply(this,args);
};
const close = WindowHost.prototype.close;
WindowHost.prototype.close = async function(id) {
  if (id !== tab || armed) return close.call(this,id);
  armed = true;
  try { await close.call(this,id); result = 'closed'; }
  catch (error) { result = error.message; throw error; }
};
const exportTask = BrowsingSession.prototype.exportTask;
BrowsingSession.prototype.exportTask = function() {
  const task = exportTask.call(this);
  if (refuse && task.id === target && currentDraft(task) === fresh) {
    injections++;
    throw new Error('Synthetic newer capture failure');
  }
  return task;
};
function currentDraft(task) { return task.nodes.find(n => n.id === task.currentId).presentation.addressDraft; }
function diskDraft(id) {
  const dir = path.join(profile,'tasks-v1');
  const manifest = JSON.parse(fs.readFileSync(path.join(dir,'manifest.json'),'utf8'));
  assert.ok(manifest.paths.some(p => p.id === id));
  return currentDraft(JSON.parse(fs.readFileSync(path.join(dir,'gen-' + manifest.generation,id + '.json'),'utf8')));
}
let stage = 'startup';
const deadline = setTimeout(() => { console.error('deadline', phase, stage); app.exit(1); },60000);
async function until(label, check) {
  stage = label;
  for (let i = 0; i < 200; i++) {
    if (await check()) return;
    await new Promise(resolve => setTimeout(resolve,35));
  }
  throw new Error('timeout: ' + label);
}
require(process.env.GRID_STAGED_DIST + '/main.js');
app.whenReady().then(async () => {
  const display = screen.getPrimaryDisplay();
  console.log('race-environment', JSON.stringify({phase,pid:process.pid,scale:display.scaleFactor,area:display.workAreaSize,arch:process.arch,electron:process.versions.electron}));
  await until('initial window',() => BrowserWindow.getAllWindows().length === 1);
  const win = BrowserWindow.getAllWindows()[0];
  const ui = code => win.webContents.executeJavaScript(code);
  const state = () => ui('window.grid.state()');
  const value = () => ui('document.querySelector("#input").value');
  const click = async selector => {
    stage = 'click ' + selector;
    const pos = await ui('(()=>{const b=document.querySelector('+JSON.stringify(selector)+');if(!b||b.disabled)return null;b.scrollIntoView({block:"nearest"});const r=b.getBoundingClientRect(),x=Math.floor(r.x+r.width/2),y=Math.floor(r.y+r.height/2);return r.width>0&&r.height>0&&b.contains(document.elementFromPoint(x,y))?{x,y}:null;})()');
    assert.ok(pos,'visible, enabled target: ' + selector);
    win.focus();win.webContents.focus();
    for(const type of ['mouseDown','mouseUp']) win.webContents.sendInputEvent({type,button:'left',clickCount:1,...pos});
  };
  const input = async text => {
    await ui('document.querySelector("#input").focus();document.querySelector("#input").select()');
    await win.webContents.insertText(text);
    await until('draft applied: '+text,async()=> (await state()).presentation.addressDraft === text && await value() === text);
  };
  await until('preload',async () => {try {return Boolean(await ui('window.grid && window.gridFlushDrafts && document.querySelector(".tab-entry.selected")'));} catch {return false;}});
  assert.equal(app.getPath('userData'),profile);
  if(phase === 'restore') {
    const expected = JSON.parse(fs.readFileSync(marker,'utf8'));
    assert.notEqual(process.pid,expected.pid);
    assert.equal(diskDraft(expected.target),fresh);
    assert.notEqual((await state()).path.id,expected.target);
    await click('#storage-toggle');
    await until('restore button', () => ui('!document.querySelector("#storage-panel").hidden && !!document.getElementById("storage-restore-'+expected.target+'")'));
    await click('#storage-restore-'+expected.target);
    await until('newer draft read back in the UI',async () => {
      const s = await state();
      return s.path.id === expected.target && s.entryId === expected.entry && s.presentation.addressDraft === fresh && await value() === fresh && !s.storagePanelOpen;
    });
    assert.equal(injections,0);
  } else {
    await click('#new-tab');
    await until('second tab',async() => (await state()).tabs.length === 2 && await ui('document.querySelectorAll(".tab-entry").length === 2'));
    await ui('window.grid.storageFlush()');
    const s = await state(); tab = s.activeTabId; target = s.path.id;
    await input(old);
    await click('.tab-entry.selected .tab-close');
    await until('old close commit before manifest',()=>writing);
    refuse = true;
    await input(fresh);
    await until('failed newer capture',async()=> injections > 0 && (await state()).storage.status === 'error');
    assert.ok((await state()).tabs.some(t=>t.id === tab));
    resume();
    await until('close settled',()=> Boolean(result));
    assert.equal(diskDraft(target),old);
    if(phase === 'control') {
      assert.equal(result,'closed','exact old release should exhibit a false close');
      assert.ok(!(await state()).tabs.some(t=>t.id === tab));
    } else {
      assert.match(result,/标签已保留/);
      await until('retry prompt',()=>ui('document.querySelector("#error").textContent.includes("标签已保留") && !document.querySelector("#error").classList.contains("hidden")'));
      const retained = await state();
      assert.equal(retained.activeTabId,tab);
      assert.equal(retained.storage.status,'error');
      assert.equal(retained.presentation.addressDraft,fresh);
      assert.equal(await value(),fresh);
      await click('#storage-toggle');
      await until('visible manual retry',()=>ui('!document.querySelector("#storage-panel").hidden && document.querySelector("#storage-save").textContent.includes("重试")'));
      assert.equal(diskDraft(target),old);
      refuse = false;
      await click('#storage-save');
      await until('saved after retry',async()=> (await state()).storage.status === 'saved' && await ui('!document.querySelector("#storage-save").disabled'));
      assert.equal(diskDraft(target),fresh);
      await click('#storage-close');
      await until('panel closed',()=>ui('document.querySelector("#storage-panel").hidden'));
      await click('.tab-entry.selected .tab-close');
      await until('safe tab close',async()=>!(await state()).tabs.some(t=>t.id === tab));
      await ui('window.grid.storageFlush()');
      assert.equal(diskDraft(target),fresh);
      fs.writeFileSync(marker,JSON.stringify({target,entry:s.entryId,pid:process.pid}));
    }
  }
  assert.equal(network,0);
  app.once('will-quit',()=>{ console.log('race-complete',phase); clearTimeout(deadline); });
  app.quit();
}).catch(error=>{console.error('race-failed',phase,stage,error);app.exit(1);});
