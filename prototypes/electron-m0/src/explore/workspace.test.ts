import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmdirSync, rmSync, statSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ExploreWorkspace } from './workspace';
const tab='10000000-0000-4000-8000-000000000001';
const first='10000000-0000-4000-8000-000000000002';
const second='10000000-0000-4000-8000-000000000003';
const round=(id:string,parent?:string)=>({id,parent,query:'测试',hits:[],directions:[],status:'ready',directionStatus:'',scroll:73});
const fixture=()=>({version:1,active:tab,tabs:[{id:tab,root:first,current:second,draft:'未提交',rounds:[round(first),round(second,first)]}]});
function isolated(fn:(dir:string)=>void){
  const dir=mkdtempSync(path.join(tmpdir(),'grid-workspace-unit-'));
  try{fn(dir);}finally{rmSync(dir,{recursive:true,force:true});}
}
test('read/write/clear intact data, with separate sample workspace and no credential fields',()=>isolated(dir=>{
  const store=new ExploreWorkspace(dir,false), sample=new ExploreWorkspace(dir,true);
  assert.deepEqual(store.read(),{state:null,warning:false,issue:null});
  store.save(fixture());
  assert.equal(store.read().state?.tabs[0].draft,'未提交');
  assert.deepEqual(sample.read(),{state:null,warning:false,issue:null});
  sample.save(fixture());
  assert.throws(()=>store.save({...fixture(),modelApiKey:'sample-key'}));
  store.clear();
  assert.deepEqual(store.read(),{state:null,warning:false,issue:null});
  assert.equal(sample.read().state?.tabs[0].current,second);
}));
test('an invalid graph or unsafe evidence URL never replaces the last complete snapshot',()=>isolated(dir=>{
  const store=new ExploreWorkspace(dir,false);
  const file=path.join(dir,'explore-workspace.json');
  store.save(fixture());
  const original=readFileSync(file,'utf8');
  const cycle=fixture();cycle.tabs[0].rounds[1].parent=second;
  assert.throws(()=>store.save(cycle));
  const broken=fixture();broken.tabs[0].current=tab;
  assert.throws(()=>store.save(broken));
  const evidence={...round(second,first),hits:[{title:'t',site:'x',url:'https://user:pass@example.com/',snippet:'s',date:null}]};
  const bad=fixture();assert.throws(()=>store.save({...bad,tabs:[{...bad.tabs[0],rounds:[round(first),evidence]}]}));
  assert.equal(readFileSync(file,'utf8'),original);
}));
test('invalid storage is detected without auto-overwriting or deleting the original',()=>isolated(dir=>{
  const file=path.join(dir,'explore-workspace.json');
  writeFileSync(file,'{"version":9}');
  const store=new ExploreWorkspace(dir,false);
  assert.deepEqual(store.read(),{state:null,warning:true,issue:'unsupported-version'});
  assert.equal(readFileSync(file,'utf8'),'{"version":9}');
}));
test('closed and open tabs have disjoint identities and survive an independently reopened workspace',()=>isolated(dir=>{
  const store=new ExploreWorkspace(dir,false);
  const prior=fixture();store.save(prior);
  assert.equal(store.read().state?.version,1);
  const archived={...prior.tabs[0],id:'10000000-0000-4000-8000-000000000004',draft:'最新关闭草稿'};
  const value={...prior,version:2,closed:[archived]};
  store.save(value);
  const reopened=new ExploreWorkspace(dir,false).read().state;
  assert.equal(reopened?.version,2);
  if(reopened?.version===2)assert.deepEqual(reopened.closed,JSON.parse(JSON.stringify([archived])));
  assert.throws(()=>store.save({...value,closed:[prior.tabs[0]]}));
  assert.throws(()=>store.save({...value,active:archived.id}));
  assert.throws(()=>store.save({...value,closed:[{...archived,current:tab}]}));
  assert.deepEqual(store.read().state,reopened);
}));
test('workspace detected as damaged refuses all writes until explicit clear',()=>isolated(dir=>{
  const file=path.join(dir,'explore-workspace.json');
  const original='{"version":9}';
  writeFileSync(file,original);
  const store=new ExploreWorkspace(dir,false);
  assert.equal(store.read().warning,true);
  assert.throws(()=>store.save(fixture()),/needs recovery/);
  assert.equal(readFileSync(file,'utf8'),original);
  store.clear();
  store.save(fixture());
  assert.equal(store.read().state?.tabs[0].draft,'未提交');
}));
test('v3 preserves separate dormant top and branch drafts in open and closed records',()=>isolated(dir=>{
  const prior=fixture();
  const current=prior.tabs[0];
  const open={...current,rounds:[{...round(first),topDraft:'',branchDraft:'父层未提交'},round(second,first)]};
  const closed={...open,id:'10000000-0000-4000-8000-000000000004'};
  const store=new ExploreWorkspace(dir,false);
  store.save(prior);
  assert.equal(store.read().state?.version,1);
  store.save({...prior,version:2,closed:[{...current,id:closed.id}]});
  assert.equal(store.read().state?.version,2);
  const snapshot={version:3,active:tab,tabs:[open],closed:[closed]};
  store.save(snapshot);
  assert.deepEqual(JSON.parse(JSON.stringify(new ExploreWorkspace(dir,false).read().state)),JSON.parse(JSON.stringify(snapshot)));
  assert.throws(()=>store.save({...snapshot,version:2}));
  assert.throws(()=>store.save({...snapshot,tabs:[{...open,rounds:[{...open.rounds[0],branchDraft:'a'.repeat(129)},open.rounds[1]]}]}));
  store.save({version:3,active:tab,tabs:[open]});
  assert.equal(store.read().state?.version,3);
}));

test('local read distinguishes a transient I/O problem, corrupt bytes, and a newer format',()=>isolated(dir=>{
  const file=path.join(dir,'explore-workspace.json');
  const store=new ExploreWorkspace(dir,false);
  mkdirSync(file);
  assert.deepEqual(store.read(),{state:null,warning:true,issue:'unreadable'});
  assert.throws(()=>store.save(fixture()),{kind:'blocked'});
  rmdirSync(file);
  writeFileSync(file,Buffer.from([0xff,0x03]));
  assert.deepEqual(store.read(),{state:null,warning:true,issue:'invalid'});
  assert.throws(()=>store.save(fixture()),{kind:'blocked'});
  writeFileSync(file,'{"version":9}');
  assert.deepEqual(store.read(),{state:null,warning:true,issue:'unsupported-version'});
  // Re-reading a restored copy must accept it without needing to clear it.
  const recovered=JSON.stringify(fixture());
  writeFileSync(file,recovered);
  assert.equal(store.read().issue,null);
  assert.equal(readFileSync(file,'utf8'),recovered);
  store.save(fixture());
  assert.equal(store.read().state?.version,1);
}));
test('raw recovery copy is exact, exclusive, and does not unblock or modify the source',()=>isolated(dir=>{
  const store=new ExploreWorkspace(dir,false),file=path.join(dir,'explore-workspace.json');
  const backup=path.join(dir,'backup.json');
  assert.throws(()=>store.exportTo(backup),{kind:'missing'});
  assert.equal(existsSync(backup),false);
  const damaged=Buffer.from([0x1b,0xff,0x0a,0x00]);
  writeFileSync(file,damaged);
  assert.equal(store.read().issue,'invalid');
  assert.throws(()=>store.exportTo(file),{kind:'destination-exists'});
  assert.throws(()=>store.exportTo(file+'.tmp'),{kind:'destination-exists'});
  assert.equal(existsSync(file+'.tmp'),false);
  assert.throws(()=>store.exportTo(path.join(dir,'EXPLORE-WORKSPACE.JSON.TMP')),{kind:'destination-exists'});
  assert.throws(()=>store.exportTo(path.join(dir,'explore-sample-workspace.json')),{kind:'destination-exists'});
  const other=path.join(dir,'existing.json');
  writeFileSync(other,'existing user file');
  assert.throws(()=>store.exportTo(other),{kind:'destination-exists'});
  assert.equal(readFileSync(other,'utf8'),'existing user file');
  store.exportTo(backup);
  assert.deepEqual(readFileSync(backup),damaged);
  assert.deepEqual(readFileSync(file),damaged);
  assert.throws(()=>store.save(fixture()),{kind:'blocked'});
}));
test('out-of-limit profile is preserved but is neither read nor exported',()=>isolated(dir=>{
  const store=new ExploreWorkspace(dir,false),file=path.join(dir,'explore-workspace.json');
  const backup=path.join(dir,'backup.json');
  const size=16*1024*1024+1;
  writeFileSync(file,'');
  truncateSync(file,size);
  assert.deepEqual(store.read(),{state:null,warning:true,issue:'too-large'});
  assert.throws(()=>store.exportTo(backup),{kind:'too-large'});
  assert.equal(existsSync(backup),false);
  assert.equal(statSync(file).size,size);
}));
test('v4 records observed search times and bounded per-direction drafts in open and closed rounds',()=>isolated(dir=>{
  const prior=fixture(), current=prior.tabs[0];
  const enriched={...round(second,first), searchedAt:1_800_000_000_000, directionDrafts:[['SQLite WAL','去查原文'],['PostgreSQL backup','看恢复边界']]};
  const open={...current,rounds:[round(first),enriched]};
  const closed={...open,id:'10000000-0000-4000-8000-000000000004'};
  const value={...prior,version:4,tabs:[open],closed:[closed]};
  const store=new ExploreWorkspace(dir,false);
  store.save(value);
  const file=path.join(dir,'explore-workspace.json');
  const bytes=readFileSync(file);
  const reopen=new ExploreWorkspace(dir,false).read();
  assert.equal(reopen.issue,null);
  assert.deepEqual(JSON.parse(JSON.stringify(reopen.state)),JSON.parse(JSON.stringify(value)));
  assert.throws(()=>store.save({...value,version:3}),{kind:'invalid'});
  for(const bad of [
    {...enriched,searchedAt:-1},
    {...enriched,searchedAt:1.5},
    {...enriched,searchedAt:8_640_000_000_000_001},
    {...enriched,directionDrafts:[['same','one'],['same','two']]},
    {...enriched,directionDrafts:[['','draft']]},
    {...enriched,directionDrafts:[['seed','']]},
    {...enriched,directionDrafts:Array.from({length:17},(_,i)=>['seed'+i,'draft'])},
  ])assert.throws(()=>store.save({...value,tabs:[{...open,rounds:[round(first),bad]}]}),{kind:'invalid'});
  assert.deepEqual(readFileSync(file),bytes);
}));
