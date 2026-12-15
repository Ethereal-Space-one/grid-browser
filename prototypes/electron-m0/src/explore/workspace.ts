import { closeSync, constants, fstatSync, linkSync, mkdirSync, mkdtempSync, openSync, readSync, realpathSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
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
const directionDrafts=z.array(z.tuple([query,z.string().min(1).max(128)])).max(16)
  .refine(drafts=>new Set(drafts.map(([seed])=>seed)).size===drafts.length);
const observedRound=draftRound.extend({searchedAt:z.number().int().min(0).max(8_640_000_000_000_000).optional(),directionDrafts:directionDrafts.optional()});
const observedTab=tab.extend({rounds:z.array(observedRound).max(64)});
const schema=z.discriminatedUnion('version',[
  z.object({version:z.literal(1),...layout}).strict(),
  z.object({version:z.literal(2),...layout,closed:z.array(tab).min(1).max(100)}).strict(),
  z.object({version:z.literal(3),active:id,tabs:z.array(draftTab).min(1).max(12),
    closed:z.array(draftTab).min(1).max(100).optional()}).strict(),
  z.object({version:z.literal(4),active:id,tabs:z.array(observedTab).min(1).max(12),
    closed:z.array(observedTab).min(1).max(100).optional()}).strict(),
]);
type Workspace=z.infer<typeof schema>;

function validated(value:unknown):Workspace{
  const version=typeof value==='object'&&value!==null&&'version' in value?value.version:null;
  if(typeof version==='number'&&Number.isSafeInteger(version)&&version>4)throw new WorkspaceStorageError('unsupported-version');
  const state=schema.safeParse(value);
  if(!state.success)throw new WorkspaceStorageError('invalid');
  const data=state.data;
  const all=[...data.tabs,...(data.version===1?[]:data.closed??[])];
  if(new Set(all.map(t=>t.id)).size!==all.length||!data.tabs.some(t=>t.id===data.active))throw new WorkspaceStorageError('invalid');
  for(const t of all){
    if(!t.rounds.length){if(t.root!==null||t.current!==null)throw new WorkspaceStorageError('invalid');continue;}
    const rounds=new Map(t.rounds.map(n=>[n.id,n]));
    const root=t.root&&rounds.get(t.root);
    if(!root||root.parent||!t.current||!rounds.has(t.current)||rounds.size!==t.rounds.length)throw new WorkspaceStorageError('invalid');
    for(const n of t.rounds){
      const visited=new Set<string>();
      let step:typeof n|undefined=n;
      while(step&&step!==root&&!visited.has(step.id)){visited.add(step.id);step=step.parent?rounds.get(step.parent):undefined;}
      if(step!==root||n.directions.some(d=>d.sourceIds.some(i=>i>n.hits.length)))throw new WorkspaceStorageError('invalid');
    }
  }
  return data;
}

export type WorkspaceIssue='invalid'|'unsupported-version'|'too-large'|'unreadable';
export type WorkspaceFault=WorkspaceIssue|'blocked'|'full'|'read-only'|'unavailable'|'destination-exists'|'missing';
export type WorkspaceReadResult={state:Workspace|null;warning:boolean;issue:WorkspaceIssue|null};

export class WorkspaceStorageError extends Error{
  constructor(readonly kind:WorkspaceFault){
    super({
      invalid:'Invalid workspace',
      'unsupported-version':'Unsupported workspace version',
      'too-large':'Workspace exceeds local limit',
      unreadable:'Stored workspace is unreadable',
      blocked:'Stored workspace needs recovery',
      full:'Not enough space to write workspace',
      'read-only':'Workspace location is not writable',
      unavailable:'Workspace storage is unavailable',
      'destination-exists':'Export destination already exists or is reserved',
      missing:'Stored workspace does not exist',
    }[kind]);
    this.name='WorkspaceStorageError';
  }
}

function writeFault(error:unknown):WorkspaceStorageError{
  if(error instanceof WorkspaceStorageError)return error;
  const code=(error as NodeJS.ErrnoException).code;
  if(code==='ENOSPC'||code==='EDQUOT')return new WorkspaceStorageError('full');
  if(code==='EACCES'||code==='EPERM'||code==='EROFS')return new WorkspaceStorageError('read-only');
  if(code==='EEXIST')return new WorkspaceStorageError('destination-exists');
  return new WorkspaceStorageError('unavailable');
}

function removeIfPresent(file:string){
  try{unlinkSync(file);}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}
}

export class ExploreWorkspace{
  private readonly file:string;
  private blocked=false;
  constructor(private readonly directory:string,sample:boolean){
    this.file=path.join(directory,sample?'explore-sample-workspace.json':'explore-workspace.json');
  }
  private readBytes():Buffer{
    let fd:number;
    try{fd=openSync(this.file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);}
    catch(e){throw new WorkspaceStorageError((e as NodeJS.ErrnoException).code==='ENOENT'?'missing':'unreadable');}
    try{
      const stat=fstatSync(fd);
      if(!stat.isFile())throw new WorkspaceStorageError('unreadable');
      if(stat.size>LIMIT)throw new WorkspaceStorageError('too-large');
      const bytes=Buffer.alloc(stat.size);
      for(let offset=0;offset<bytes.length;){
        const n=readSync(fd,bytes,offset,bytes.length-offset,offset);
        if(!n)throw new WorkspaceStorageError('unreadable');
        offset+=n;
      }
      const end=fstatSync(fd);
      if(end.size!==stat.size||end.mtimeMs!==stat.mtimeMs||end.ctimeMs!==stat.ctimeMs)throw new WorkspaceStorageError('unreadable');
      return bytes;
    }catch(e){throw e instanceof WorkspaceStorageError?e:new WorkspaceStorageError('unreadable');}
    finally{closeSync(fd);}
  }
  read():WorkspaceReadResult{
    try{
      const bytes=this.readBytes();
      let data:unknown;
      try{data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}
      catch{throw new WorkspaceStorageError('invalid');}
      const state=validated(data);
      this.blocked=false;
      return {state,warning:false,issue:null};
    }catch(e){
      const kind=e instanceof WorkspaceStorageError?e.kind:'unreadable';
      if(kind==='missing'){this.blocked=false;return {state:null,warning:false,issue:null};}
      const issue=kind==='invalid'||kind==='too-large'||kind==='unsupported-version'?kind:'unreadable';
      this.blocked=true;
      return {state:null,warning:true,issue};
    }
  }
  save(value:unknown):void{
    if(this.blocked)throw new WorkspaceStorageError('blocked');
    const data=JSON.stringify(validated(value));
    if(Buffer.byteLength(data)>LIMIT)throw new WorkspaceStorageError('too-large');
    const temp=this.file+'.tmp';
    try{
      mkdirSync(this.directory,{recursive:true,mode:0o700});
      removeIfPresent(temp);
      try{
        writeFileSync(temp,data,{flag:'wx',mode:0o600,flush:true});
        renameSync(temp,this.file);
      }catch(e){
        try{removeIfPresent(temp);}catch{}
        throw e;
      }
    }catch(e){throw writeFault(e);}
  }
  // Caller supplies a local path selected by the user through a trusted native dialog.
  // Recovery copies the last on-disk bytes, never unsaved UI drafts or site data.
  exportTo(destination:string):void{
    const bytes=this.readBytes();
    let staging:string|undefined;
    try{
      if(!path.isAbsolute(destination))throw new WorkspaceStorageError('unavailable');
      const parent=realpathSync(path.dirname(destination));
      const target=path.join(parent,path.basename(destination));
      const profile=realpathSync(this.directory);
      const name=path.basename(target).toLowerCase();
      const reserved=/^explore-(?:sample-)?(?:workspace|favorites)\.json(?:\.tmp)?$/.test(name);
      if(parent===profile&&reserved)throw new WorkspaceStorageError('destination-exists');
      staging=mkdtempSync(path.join(parent,'.grid-workspace-export-'));
      const payload=path.join(staging,'workspace');
      writeFileSync(payload,bytes,{flag:'wx',mode:0o600,flush:true});
      // Same-directory hard link publishes the complete copy without clobbering any target.
      linkSync(payload,target);
    }catch(e){throw writeFault(e);}
    finally{
      if(staging){
        try{removeIfPresent(path.join(staging,'workspace'));}catch{}
        try{rmdirSync(staging);}catch{}
      }
    }
  }
  clear():void{
    try{
      removeIfPresent(this.file+'.tmp');
      removeIfPresent(this.file);
      this.blocked=false;
    }catch(e){throw writeFault(e);}
  }
}
