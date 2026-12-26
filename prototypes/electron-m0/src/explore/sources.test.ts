import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseDirections,sources } from './sources';
const entry={label:'备份恢复',query:'SQLite 备份恢复',sourceIds:[1]};
test('No duplicate, same-query or unbound direction is rendered',()=>{
  assert.deepEqual(parseDirections({directions:[entry,{...entry,label:'同一方向'},{...entry,query:'另一个问题',sourceIds:[2]}]},1,'主问题'),[entry]);
  assert.deepEqual(parseDirections({directions:[entry]},1,entry.query),[]);
  assert.deepEqual(parseDirections({directions:[{...entry,verdict:'use SQLite'}]},1,'原始问题'),[]);
});
test('Malformed suggestions do not consume a query or a direction slot',()=>{
  const another={...entry,query:'备份步长',sourceIds:[2]};
  const third={...entry,query:'备份一致性'};
  const overflow={...entry,query:'备份锁'};
  assert.deepEqual(parseDirections({directions:[
    null,{...entry,sourceIds:[]},{...entry,label:'a'.repeat(37)},entry,
    {...another,sourceIds:[3]},another,{...third,verdict:'unsupported field'},third,overflow,
  ]},2,'主问题'),[entry,another,third]);
});
test('The response still requires an exact directions array envelope',()=>{
  for(const raw of [null,{},{directions:{}},[entry],{directions:[entry],verdict:'use SQLite'}]){
    assert.throws(()=>parseDirections(raw,1,'原始问题'));
  }
  assert.deepEqual(parseDirections({directions:[]},1,'原始问题'),[]);
});
test('Valid extra citations and directions are capped without losing the search guidance',()=>{
  const over={...entry,sourceIds:[4,2,4,1,3]};
  const next={...entry,query:'另一个问题',sourceIds:[6]};
  const others=['备份步长','备份锁','备份一致性'].map(query=>({...entry,query}));
  assert.deepEqual(parseDirections({directions:[over,next,...others]},5,'主问题'),[
    {...over,sourceIds:[4,2,1]},...others.slice(0,2)
  ]);
});
test('Search and model use separate secrets; model sees snippets only and never triggers search',async()=>{
  const requests:{url:string;headers:Headers;body:any}[]=[];
  const provider=sources({search:()=> 'search-test',model:()=> 'model-test'},async (url,opt)=>{
    requests.push({url:String(url),headers:new Headers(opt?.headers),body:JSON.parse(String(opt?.body))});
    return new Response(JSON.stringify(String(url).endsWith('/search')?{results:[
      {title:'官方文档',url:'https://sqlite.org/backup.html',snippet:'公开摘要',summary:'不能发送'},
      {title:'本机',url:'http://127.0.0.1:8800',snippet:'不展示'}
    ]}:{choices:[{message:{content:JSON.stringify({directions:[{...entry,sourceIds:[]},entry]})}}]}));
  });
  const signal=new AbortController().signal;
  const hits=await provider.search('SQLite',signal);
  assert.equal(hits.length,1);assert.equal(requests.length,1);
  assert.deepEqual(await provider.organize('SQLite','SQLite',hits,signal),[entry]);
  assert.equal(requests.length,2);assert.equal(requests[0].headers.get('Authorization'),'Bearer search-test');
  assert.equal(requests[1].headers.get('Authorization'),'Bearer model-test');
  assert.doesNotMatch(JSON.stringify(requests[1].body),/不能发送|127\.0\.0\.1|search-test/);
});

test('Equivalent spacing cannot offer a duplicate search or hide a distinct branch',()=>{
  const duplicate={...entry,query:'SQLite\t 备份恢复'};
  const distinct={...entry,query:'SQLite  并发写入'};
  const another={...entry,query:'SQLite 锁'};
  const expected={...distinct,query:'SQLite 并发写入'};
  assert.deepEqual(parseDirections({directions:[duplicate,distinct,{...distinct,query:'SQLite\n并发写入'},another]},1,'SQLite 备份恢复'),[expected,another]);
});
