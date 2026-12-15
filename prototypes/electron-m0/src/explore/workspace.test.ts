import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
  assert.deepEqual(store.read(),{state:null,warning:false});
  store.save(fixture());
  assert.equal(store.read().state?.tabs[0].draft,'未提交');
  assert.deepEqual(sample.read(),{state:null,warning:false});
  sample.save(fixture());
  assert.throws(()=>store.save({...fixture(),modelApiKey:'sample-key'}));
  store.clear();
  assert.deepEqual(store.read(),{state:null,warning:false});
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
  assert.deepEqual(store.read(),{state:null,warning:true});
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
