import { closeSync, fstatSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { searchHitSchema } from '../contracts/browsing';
import { checkedUrl } from '../intent';
import { query } from './sources';

const LIMIT=16*1024*1024;
const id=z.uuid();
const hit=searchHitSchema.extend({url:z.string().max(8192).refine(url=>{
  try{return checkedUrl(url).startsWith('https://');}catch{return false;}
})}).strict();
const direction=z.object({label:z.string().min(1).max(36),query,sourceIds:z.array(z.number().int().min(1).max(10)).min(1).max(3)}).strict();
const round=z.object({
  id, query, parent:id.optional(), hits:z.array(hit).max(10), directions:z.array(direction).max(3),
  status:z.enum(['ready','error','interrupted']), directionStatus:z.enum(['','empty','failed']),
  scroll:z.number().finite().min(0).max(10_000_000),
}).strict();
const tab=z.object({id,root:id.nullable(),current:id.nullable(),draft:z.string().max(512),rounds:z.array(round).max(64)}).strict();
const layout={active:id,tabs:z.array(tab).min(1).max(12)};
const draftRound=round.extend({topDraft:z.string().max(512).optional(),branchDraft:z.string().min(1).max(128).optional()});
const draftTab=tab.extend({rounds:z.array(draftRound).max(64)});
const schema=z.discriminatedUnion('version',[
  z.object({version:z.literal(1),...layout}).strict(),
  z.object({version:z.literal(2),...layout,closed:z.array(tab).min(1).max(100)}).strict(),
  z.object({version:z.literal(3),active:id,tabs:z.array(draftTab).min(1).max(12),
    closed:z.array(draftTab).min(1).max(100).optional()}).strict(),
]);
type Workspace=z.infer<typeof schema>;

function validated(value:unknown):Workspace{
  const state=schema.safeParse(value);
  if(!state.success)throw new Error('Invalid workspace');
  const data=state.data;
  const all=[...data.tabs,...(data.version===1?[]:data.closed??[])];
  if(new Set(all.map(t=>t.id)).size!==all.length||!data.tabs.some(t=>t.id===data.active))throw new Error('Invalid workspace tabs');
  for(const t of all){
    if(!t.rounds.length){if(t.root!==null||t.current!==null)throw new Error('Invalid blank tab');continue;}
    const rounds=new Map(t.rounds.map(n=>[n.id,n]));
    const root=t.root&&rounds.get(t.root);
    if(!root||root.parent||!t.current||!rounds.has(t.current)||rounds.size!==t.rounds.length)throw new Error('Invalid workspace rounds');
    for(const n of t.rounds){
      const visited=new Set<string>();
      let step:typeof n|undefined=n;
      while(step&&step!==root&&!visited.has(step.id)){visited.add(step.id);step=step.parent?rounds.get(step.parent):undefined;}
      if(step!==root||n.directions.some(d=>d.sourceIds.some(i=>i>n.hits.length)))throw new Error('Invalid workspace branch');
    }
  }
  return data;
}

export class ExploreWorkspace{
  private readonly file:string;
  private blocked=false;
  constructor(private readonly directory:string,sample:boolean){
    this.file=path.join(directory,sample?'explore-sample-workspace.json':'explore-workspace.json');
  }
  read():{state:Workspace|null;warning:boolean}{
    let fd;
    try{
      fd=openSync(this.file,'r');
      const stat=fstatSync(fd);
      if(!stat.isFile()||stat.size>LIMIT)throw new Error('Invalid workspace file');
      const state=validated(JSON.parse(readFileSync(fd,'utf8')));
      this.blocked=false;return {state,warning:false};
    }catch(e){
      this.blocked=(e as NodeJS.ErrnoException).code!=='ENOENT';
      return {state:null,warning:this.blocked};
    }finally{if(fd!==undefined)closeSync(fd);}
  }
  save(value:unknown):void{
    if(this.blocked)throw new Error('Stored workspace needs recovery');
    const data=JSON.stringify(validated(value));
    if(Buffer.byteLength(data)>LIMIT)throw new Error('Workspace exceeds local limit');
    mkdirSync(this.directory,{recursive:true,mode:0o700});
    const temp=this.file+'.tmp';
    try{unlinkSync(temp);}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}
    try{
      writeFileSync(temp,data,{flag:'wx',mode:0o600,flush:true});
      renameSync(temp,this.file);
    }catch(e){
      try{unlinkSync(temp);}catch{}
      throw e;
    }
  }
  clear():void{
    try{unlinkSync(this.file+'.tmp');}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}
    try{unlinkSync(this.file);}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}
    this.blocked=false;
  }
}
