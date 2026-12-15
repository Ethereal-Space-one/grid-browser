import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ExploreFavorites } from './favorites';

test('only migrate old favorites once, preserve intentional removals and isolate sample mode',()=>{
  const dir=mkdtempSync(path.join(tmpdir(),'explore-favorites-'));
  try{
    const legacy={saved:['A'],pages:[['https://example.com','Title']]};
    const p=new ExploreFavorites(dir,false);
    assert.deepEqual(p.load(legacy),legacy);
    p.save({saved:[],pages:[]});
    assert.deepEqual(new ExploreFavorites(dir,false).load(legacy),{saved:[],pages:[]});
    assert.deepEqual(new ExploreFavorites(dir,true).load(legacy),{saved:[],pages:[]});
  }finally{rmSync(dir,{recursive:true,force:true});}
});
test('invalid saves preserve the prior snapshot and a broken file is not overwritten by bootstrap',()=>{
  const dir=mkdtempSync(path.join(tmpdir(),'explore-favorites-'));
  try{
    const p=new ExploreFavorites(dir,false);
    const good=p.load({saved:['A'],pages:[]});
    assert.throws(()=>p.save({saved:[],pages:[['javascript:alert(1)','Invalid']]}));
    assert.deepEqual(p.load({saved:[],pages:[]}),good);
    writeFileSync(path.join(dir,'explore-favorites.json'),'not json');
    assert.throws(()=>p.load({saved:[],pages:[]}));
  }finally{rmSync(dir,{recursive:true,force:true});}
});
test('mixed legacy and precise round bookmarks persist and may share query text',()=>{
  const dir=mkdtempSync(path.join(tmpdir(),'explore-favorites-'));
  try{
    const p=new ExploreFavorites(dir,false);
    const tabId='10000000-0000-4000-8000-000000000000', first='20000000-0000-4000-8000-000000000000', second='30000000-0000-4000-8000-000000000000';
    const a={query:'相同词',tabId,roundId:first}, b={query:'相同词',tabId,roundId:second};
    const data={saved:['上一版',a,b],pages:[]};
    p.save(data);
    assert.deepEqual(p.load({saved:[],pages:[]}),data);
    assert.throws(()=>p.save({saved:[a,{...a,query:'另一个标签'}],pages:[]}));
    assert.throws(()=>p.save({saved:[{...a,roundId:'wrong'}],pages:[]}));
    assert.deepEqual(p.load({saved:[],pages:[]}),data);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
