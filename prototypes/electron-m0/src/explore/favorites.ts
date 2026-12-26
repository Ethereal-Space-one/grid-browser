import { closeSync, constants, fstatSync, mkdirSync, openSync, readSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

const LIMIT=4*1024*1024;
const url=z.string().max(8192).refine(s=>{
  try{
    const u=new URL(s);
    return !u.username&&!u.password&&(u.protocol==='https:'||u.protocol==='http:'&&['localhost','127.0.0.1'].includes(u.hostname));
  }catch{return false;}
});
const query=z.string().min(1).refine(s=>[...s].length<=128);
const roundBookmark=z.object({query,tabId:z.uuid(),roundId:z.uuid()}).strict();
const schema=z.object({
  saved:z.array(z.union([query,roundBookmark])).max(100),
  pages:z.array(z.tuple([url,z.string().max(170)])).max(100),
}).strict().refine(v=>new Set(v.saved.map(s=>typeof s==='string'?'query:'+s:'round:'+s.tabId+':'+s.roundId)).size===v.saved.length&&new Set(v.pages.map(([u])=>u)).size===v.pages.length);
type Favorites=z.infer<typeof schema>;

export class ExploreFavorites{
  private readonly file:string;
  constructor(private readonly directory:string,private readonly sample:boolean){
    this.file=path.join(directory,sample?'explore-sample-favorites.json':'explore-favorites.json');
  }
  load(legacy:unknown):Favorites{
    let fd:number|undefined;
    try{fd=openSync(this.file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);}
    catch(e){
      if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;
      return this.save(this.sample?{saved:[],pages:[]}:legacy);
    }
    try{
      const stat=fstatSync(fd);
      if(!stat.isFile()||stat.size>LIMIT)throw new Error('Invalid favorites file');
      const bytes=Buffer.alloc(stat.size);
      for(let offset=0;offset<bytes.length;){
        const n=readSync(fd,bytes,offset,bytes.length-offset,offset);
        if(!n)throw new Error('Favorites file changed during read');
        offset+=n;
      }
      const end=fstatSync(fd);
      if(end.size!==stat.size||end.mtimeMs!==stat.mtimeMs||end.ctimeMs!==stat.ctimeMs)throw new Error('Favorites file changed during read');
      return schema.parse(JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes)));
    }finally{closeSync(fd);}
  }
  save(value:unknown):Favorites{
    const valid=schema.parse(value), data=JSON.stringify(valid);
    if(Buffer.byteLength(data)>LIMIT)throw new Error('Favorites exceed local limit');
    mkdirSync(this.directory,{recursive:true,mode:0o700});
    const temp=this.file+'.tmp';
    try{unlinkSync(temp);}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}
    try{
      writeFileSync(temp,data,{flag:'wx',mode:0o600,flush:true});
      renameSync(temp,this.file);
      return valid;
    }catch(e){
      try{unlinkSync(temp);}catch{}
      throw e;
    }
  }
}
