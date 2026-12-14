// QA branch only. Run the untouched, unpacked .app using a throwaway profile.
// Browser control is the repository's own smoke-package-flow.cjs helper.
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { promises: fs } = require('node:fs');
const path = require('node:path');
const { tmpdir } = require('node:os');
const { pathToFileURL } = require('node:url');
const bundle = path.resolve(process.argv[2]), output = path.resolve(process.argv[3]);
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, label, timeout = 12000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { if (await check()) return; await delay(40); }
  throw new Error(label + ' timeout');
}
class Cdp {
  constructor(socket) {
    this.socket = socket; this.next = 0; this.pending = new Map(); this.exceptions = [];
    socket.addEventListener('message', event => {
      const message = JSON.parse(event.data);
      if (message.method === 'Runtime.exceptionThrown') this.exceptions.push(message.params.exceptionDetails.text);
      const pending = this.pending.get(message.id); if (!pending) return;
      this.pending.delete(message.id); clearTimeout(pending.timer);
      if (message.error) pending.reject(new Error(message.error.message)); else pending.resolve(message.result);
    });
    socket.addEventListener('close', () => {
      for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(new Error('Debug connection closed')); }
      this.pending.clear();
    });
  }
  static async connect(url) {
    const socket = new WebSocket(url);
    await new Promise((resolve, reject) => { socket.addEventListener('open', resolve, { once: true }); socket.addEventListener('error', reject, { once: true }); });
    return new Cdp(socket);
  }
  send(method, params = {}) {
    const id = ++this.next;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(method + ' timeout')); }, 8000);
      this.pending.set(id, { resolve, reject, timer }); this.socket.send(JSON.stringify({ id, method, params }));
    });
  }
  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  }
  close() { this.socket.close(); }
}
async function launch(profile) {
  const env = { ...process.env }; delete env.DEEPSEEK_API_KEY; delete env.DeepSeek_ApiKeyN; delete env.ELECTRON_RUN_AS_NODE;
  const portFile = path.join(profile, 'DevToolsActivePort'); await fs.rm(portFile, { force: true });
  const child = spawn(path.join(bundle, 'Contents/MacOS/Grid Preview'), ['--user-data-dir=' + profile, '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '', port, browser, page;
  child.stdout.on('data', data => { log += data; }); child.stderr.on('data', data => { log += data; });
  const exited = new Promise(resolve => { child.once('exit', (code, signal) => resolve({ code, signal })); child.once('error', error => resolve({ error: error.message })); });
  try {
    await until(async () => { try { port = (await fs.readFile(portFile, 'utf8')).trim().split('\n'); return port.length === 2; } catch { return false; } }, 'packaged debug port');
    browser = await Cdp.connect('ws://127.0.0.1:' + port[0] + port[1]);
    let target;
    await until(async () => { const targets = await (await fetch('http://127.0.0.1:' + port[0] + '/json/list', { signal: AbortSignal.timeout(1000) })).json(); target = targets.find(t => t.url === pathToFileURL(path.join(bundle, 'Contents/Resources/app/dist/renderer/index.html')).href); return Boolean(target); }, 'bundled renderer');
    page = await Cdp.connect(target.webSocketDebuggerUrl); await page.send('Runtime.enable');
    await until(() => page.evaluate('Boolean(window.grid && document.querySelector("#storage-list"))'), 'bundled preload');
    return { child, page, browser, exited, log: () => log };
  } catch (error) { page?.close(); browser?.close(); child.kill('SIGTERM'); await exited; throw error; }
}
async function quit(running, name) {
  // Browser.close goes through Electron's quit path; source tests independently check its save barrier.
  await running.browser.send('Browser.close').catch(() => {});
  let status;
  await Promise.race([running.exited.then(value => { status = value; }), delay(10000)]);
  if (!status) { running.child.kill('SIGTERM'); await running.exited; throw new Error('Packaged graceful quit timed out'); }
  running.page.close(); running.browser.close();
  await fs.writeFile(path.join(output, 'package-flow-' + name + '.log'), running.log());
  assert.equal(status.code, 0, JSON.stringify(status)); assert.deepEqual(running.page.exceptions, []);
}
async function verify() {
  assert.equal(process.platform, 'darwin');
  assert.equal(process.arch, 'arm64');
  assert.notEqual(process.getuid(), 0);
  const profile = await fs.mkdtemp(path.join(tmpdir(), 'grid-023-retry-'));
  const tasks = path.join(profile, 'tasks-v1');
  const old = 'before save failure / 2301', fresh = '保留新输入 / 2302';
  let running;
  const ui = expression => running.page.evaluate(expression);
  const state = () => ui('window.grid.state()');
  const value = () => ui('document.querySelector("#input").value');
  const click = async selector => {
    const pos = await ui('(()=>{const b=document.querySelector('+JSON.stringify(selector)+');if(!b||b.disabled)return null;b.scrollIntoView({block:"nearest"});const r=b.getBoundingClientRect(),x=Math.floor(r.x+r.width/2),y=Math.floor(r.y+r.height/2);return r.width>0&&r.height>0&&b.contains(document.elementFromPoint(x,y))?{x,y}:null;})()');
    assert.ok(pos, 'visible enabled button: ' + selector);
    for (const type of ['mousePressed','mouseReleased']) await running.page.send('Input.dispatchMouseEvent',{ type, button:'left',clickCount:1,...pos });
  };
  const input = async text => {
    await ui('document.querySelector("#input").focus();document.querySelector("#input").select()');
    await running.page.send('Input.insertText',{ text });
    await until(async()=> (await state()).presentation.addressDraft === text && await value() === text, 'draft applied');
  };
  async function diskDraft(id) {
    const manifest = JSON.parse(await fs.readFile(path.join(tasks,'manifest.json'),'utf8'));
    assert.ok(manifest.paths.some(p => p.id === id));
    const task = JSON.parse(await fs.readFile(path.join(tasks,'gen-'+manifest.generation,id+'.json'),'utf8'));
    return task.nodes.find(n => n.id === task.currentId).presentation.addressDraft;
  }
  try {
    running = await launch(profile);
    const pid = running.child.pid;
    await until(()=>ui('!!document.querySelector(".tab-entry.selected")'), 'first tab');
    assert.equal((await state()).keyReady, false);
    await click('#new-tab');
    await until(async()=> (await state()).tabs.length === 2 && await ui('document.querySelectorAll(".tab-entry").length === 2'), 'second tab');
    const s = await state(), tab = s.activeTabId, target = s.path.id;
    await input(old);
    await ui('window.grid.storageFlush()');
    assert.equal(await diskDraft(target), old);
    // Deny writes to this fresh tasks directory only. No changes to app code.
    const taskStat = await fs.lstat(tasks);
    assert.ok(taskStat.isDirectory() && !taskStat.isSymbolicLink());
    await fs.chmod(tasks, 0o500);
    try {
      await input(fresh);
      await click('.tab-entry.selected .tab-close');
      await until(()=>ui('document.querySelector("#error").textContent.includes("标签已保留") && !document.querySelector("#error").classList.contains("hidden")'),'failed close warning');
      const retained = await state();
      assert.equal(retained.activeTabId,tab);
      assert.equal(retained.storage.status,'error');
      assert.equal(retained.presentation.addressDraft,fresh);
      assert.equal(await value(),fresh);
      await click('#storage-toggle');
      await until(()=>ui('!document.querySelector("#storage-panel").hidden && document.querySelector("#storage-save").textContent.includes("重试")'),'visible retry action');
      assert.equal(await diskDraft(target),old);
      console.log('Grid ZIP: save failure retained active tab and new input; previous disk state intact');
    } finally {
      await fs.chmod(tasks, taskStat.mode & 0o777);
    }
    await click('#storage-save');
    await until(async()=> (await state()).storage.status === 'saved' && await ui('!document.querySelector("#storage-save").disabled'),'saved after retry');
    assert.equal(await diskDraft(target),fresh);
    await click('#storage-close');
    await until(()=>ui('document.querySelector("#storage-panel").hidden'),'panel closed');
    await click('.tab-entry.selected .tab-close');
    await until(async()=>!(await state()).tabs.some(t=>t.id === tab), 'safe tab close');
    await quit(running,'retained'); running = undefined;
    assert.equal(await diskDraft(target),fresh);
    running = await launch(profile);
    assert.notEqual(running.child.pid, pid);
    await until(()=>ui('!!document.querySelector(".tab-entry.selected")'), 'restored window');
    assert.notEqual((await state()).path.id,target);
    await click('#storage-toggle');
    await until(()=>ui('!document.querySelector("#storage-panel").hidden && !!document.getElementById("storage-restore-'+target+'")'), 'recovery action');
    await click('#storage-restore-'+target);
    await until(async()=>{
      const next = await state();
      return next.path.id === target && next.entryId === s.entryId && next.presentation.addressDraft === fresh && await value() === fresh && !next.storagePanelOpen;
    }, 'restored value in second process');
    await quit(running,'restored'); running = undefined;
    console.log('Grid ZIP: retry committed new draft, safe close, second process restored new input in UI');
  } finally {
    if (running) { running.page.close(); running.browser.close(); running.child.kill('SIGTERM'); await running.exited; }
    await fs.rm(profile,{recursive:true,force:true});
  }
}
verify().catch(error=>{ console.error(error); process.exitCode = 1; });
