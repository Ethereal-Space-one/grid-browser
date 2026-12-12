// Temporary comparison branch only. Existing CI's normal path-map + storage checks remain in place.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync, execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const project = path.resolve(__dirname,'..'), root = path.resolve(project,'../..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(),'grid-ab-'));
const run = (bin,args,cwd=root) => execFileSync(bin,args,{cwd,encoding:'utf8',timeout:90000}).trim();
const git = (args,cwd=root) => run('git',args,cwd);
const versions = [
  {name:'stable',sha:'1bb27d05a26f211f162a2271dea5d5e9f233b4fb',tree:'3731e503a0cdfdf10685d26ad196ba8ceaa45995',patched:'ae8bbd3952300b221b09a2dba7fab18630fdad4b'},
  {name:'P1',sha:'afd7d9d3dc6c1b0593ce352923c819f2e23de0da',tree:'6f77ea7574d2d089efa6a940721d84d48d6c3a7d',patched:'44566c06836b82465fb27a9e8f2e6afa2bfa60e3'}
];
const name = 'scripts/e2e-reading-flow.cjs';
const candidate = path.join(project,name);
const sha = createHash('sha256').update(fs.readFileSync(candidate)).digest('hex');
assert.equal(sha,'e08324a7c16ec86621c5f92c3218ae0b2726009edc5fa551d5a5a9b3ec124723');
const prepareOnly = process.argv.includes('--prepare-only');
if(!prepareOnly) {
  assert.equal(process.platform,'darwin'); assert.equal(process.arch,'arm64');
  assert.equal(process.versions.node.split('.')[0],'24');
  assert.equal(require('electron/package.json').version,'45.2.1');
}
console.log('grid-ab-runtime',JSON.stringify({node:process.version,platform:process.platform,arch:process.arch,runner:process.env.ImageVersion,sha}));
if(versions.some(v=>spawnSync('git',['cat-file','-e',v.sha+'^{commit}'],{cwd:root}).status !== 0)) {
  git(['fetch','--no-tags','--depth=2','https://github.com/Ethereal-Space-one/grid-browser.git',versions[1].sha]);
}
assert.equal(git(['rev-parse',versions[1].sha+'^']),versions[0].sha);
const lanes = [], failures = [], profiles = [];
function checkLane(label,fn) {
  try { fn(); } catch(error) { failures.push(label); console.error('grid-ab-error',label,error.message); }
}
try {
  for(const patched of [false,true]) for(const version of versions) {
    const label = version.name + (patched?'-candidate':'-original');
    const dir = path.join(tmp,label), app = path.join(dir,'prototypes/electron-m0');
    git(['worktree','add','--quiet','--detach',dir,version.sha]);
    lanes.push({label,dir,app,patched});
    assert.equal(git(['rev-parse','HEAD'],dir),version.sha);
    assert.equal(git(['write-tree'],dir),version.tree);
    assert.equal(git(['hash-object',name],app),'33f52d87d43848f4681a01c4a3a091be9c371cd0');
    assert.equal(git(['hash-object','package-lock.json'],app),'42624c6a8be19156d7d1e7923671eb77272d3004');
    assert.deepEqual(fs.readFileSync(path.join(app,'package-lock.json')),fs.readFileSync(path.join(project,'package-lock.json')));
    if(patched) {
      fs.copyFileSync(candidate,path.join(app,name));
      git(['add','--',name],app);
    }
    const tree = git(['write-tree'],dir);
    assert.equal(tree,patched?version.patched:version.tree);
    assert.equal(git(['diff','--name-only'],dir),'');
    fs.symlinkSync(path.join(project,'node_modules'),path.join(app,'node_modules'),'dir');
    console.log('grid-ab-verified',JSON.stringify({label,sha:version.sha,tree}));
  }
  if(prepareOnly) { console.log('Preparation only, no native checks executed.'); }
  else {
    for(const {label,app,patched} of lanes) checkLane(label,()=>{
      const test = spawnSync('npm',['run','test:e2e:path-map'],{cwd:app,encoding:'utf8',timeout:180000,maxBuffer:8*1024*1024});
      const output = [test.stdout,test.stderr].join('\n');
      console.log('grid-ab-output',label,'exit',test.status,output);
      assert.ifError(test.error); assert.equal(test.signal,null);
      const reports = output.split(/\r?\n/).filter(x=>x.startsWith('{"status":')).map(x=>JSON.parse(x));
      assert.equal(reports.length,1,'exactly one terminal reading-flow result');
      const [report] = reports;
      if(test.status === 0) {
        assert.equal(report.status,'passed'); assert.ok(report.groups > 0);
        assert.ok(output.includes('light-dark-and-window-sizes-native-bounds'));
        assert.ok(output.includes('overlay-dedicated-preload-owner-checks-no-website-bridge'));
        if(patched) {
          const samples = output.split(/\r?\n/).filter(x=>x.startsWith('layout-sample ')).map(x=>JSON.parse(x.slice(14)));
          for (const theme of ['light','dark']) for (const width of [720,1000,1280])
            assert.ok(samples.some(s=>s.theme===theme && s.width===width && s.content.width===width && s.visible && s.mapVisible && s.viewport?.open==='true'),'missing visible sample '+theme+' '+width);
        }
        console.log('grid-ab-result',label,'passed');
      } else {
        // A control can reproduce the exact prior failed assertion. Do not
        // report that as a passing run, or accept any other failing condition.
        assert.equal(patched,false); assert.equal(test.status,1);
        assert.equal(report.status,'failed');assert.equal(report.stage,'layout');
        assert.ok(report.error.startsWith('AssertionError [ERR_ASSERTION]'));
        assert.ok(report.error.includes('assert.ok(m.x>=b.x&&m.x+m.width<=b.x+b.width&&m.y>=b.y&&m.y+m.height<=820)'));
        assert.equal(report.map.view.open,'true');
        console.log('grid-ab-result',label,'CONTROL_FAILURE: original map bounds assertion reproduced');
      }
    });
    const electron = require('electron');
    for (const {label,app} of lanes.filter(x=>!x.patched)) {
      const profile = fs.mkdtempSync(path.join(os.tmpdir(),'grid-race-')); profiles.push(profile);
      const worker = path.join(app,'scripts/qa-native-race.cjs');
      fs.copyFileSync(path.join(__dirname,'qa-native-race.cjs'),worker);
      for(const phase of label==='stable-original'?['control']:['candidate','restore']) checkLane(label+'-'+phase,()=>{
        const env = {...process.env,GRID_RACE_PROFILE:profile,GRID_RACE_PHASE:phase};
        delete env.ELECTRON_RUN_AS_NODE;
        const test = spawnSync(electron,[worker],{cwd:app,encoding:'utf8',timeout:90000,env});
        console.log('grid-race-output',label,phase,test.status,test.stdout,test.stderr);
        assert.ifError(test.error); assert.equal(test.signal,null);
        assert.equal(test.status,0); assert.ok(test.stdout.split(/\r?\n/).includes('race-complete '+phase));
      });
    }
    assert.deepEqual(failures,[],'native gate did not complete');
    console.log('grid-ab-verified-candidates-and-storage: completed; see individual original control results');
  }
} finally {
  for (const {dir} of lanes) git(['worktree','remove','--force',dir]);
  for (const profile of profiles) fs.rmSync(profile,{recursive:true,force:true});
  fs.rmdirSync(tmp);
}
