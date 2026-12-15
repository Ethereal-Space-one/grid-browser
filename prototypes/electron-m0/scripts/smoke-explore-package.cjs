const {spawnSync}=require('node:child_process');
const {mkdtempSync,rmSync,readFileSync}=require('node:fs');
const {tmpdir}=require('node:os');
const path=require('node:path'), assert=require('node:assert/strict');
const bundle=path.resolve(process.argv[2]||'.local/explore/Grid Explore.app');
const binary=path.join(bundle,'Contents','MacOS','Grid Explore');
const build=JSON.parse(readFileSync(path.join(bundle,'Contents/Resources/app/build-info.json'),'utf8'));
assert.equal(build.mode,'explore');
const profile=mkdtempSync(path.join(tmpdir(),'grid-explore-package-'));
const env={...process.env};
for(const k of ['GRID_SEARCH_API_KEY','GRID_MODEL_API_KEY','GRID_EXPLORE_SAMPLE','ELECTRON_RUN_AS_NODE'])delete env[k];
try{
  const run=spawnSync(binary,['--explore-smoke','--user-data-dir='+profile],{env,encoding:'utf8',timeout:25000});
  assert.equal(run.status,0,run.error?.message||run.stderr);
  const line=run.stdout.split('\n').find(line=>line.includes('"explorePackage":"passed"'));
  assert.ok(line,'the packaged app must actually start in Explore');
  const result=JSON.parse(line);
  assert.equal(result.ready,true);assert.equal(result.credentialFree,true);
  console.log(JSON.stringify({...result,mode:build.mode,architecture:build.architecture}));
}finally{rmSync(profile,{recursive:true,force:true});}
