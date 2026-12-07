import { randomUUID } from 'node:crypto';
import { lstatSync, openSync, closeSync, readFileSync, fstatSync, constants, promises as fs } from 'node:fs';
import path from 'node:path';
import { TaskRepository } from './task-repository';

const marker = 'grid-recovery-selection.json';
const profileName = /^recovery-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
function isMissing(e:unknown) { return (e as NodeJS.ErrnoException).code==='ENOENT'; }
function directory(dir:string) { if(!lstatSync(dir).isDirectory()) throw new Error('恢复目录不可用；未打开或重建旧空间。'); }
/** Only a generated sibling name, never a user-supplied filesystem path. */
export function selectedProfile(base:string):string {
  try {directory(base);} catch(e) {if(isMissing(e))return base;throw e;}
  const file=path.join(base,marker);
  try {const stat=lstatSync(file);if(!stat.isFile()||stat.size>128)throw new Error('恢复标记异常。');}catch(e){if(isMissing(e))return base;throw e;}
  const fd=openSync(file,constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
  let value:string;
  try {if(!fstatSync(fd).isFile()||fstatSync(fd).size>128)throw new Error('恢复标记异常。');value=JSON.parse(readFileSync(fd,'utf8'));}finally{closeSync(fd);}
  if(typeof value!=='string'||!profileName.test(value))throw new Error('恢复标记无效。');
  const result=path.join(base,value);directory(result);directory(path.join(result,'tasks-v1'));
  if(!lstatSync(path.join(result,'tasks-v1','manifest.json')).isFile())throw new Error('恢复清单不可用。');
  return result;
}

async function syncDirectory(dir:string) {
  let fd;try {fd=await fs.open(dir,'r');await fd.sync();}
  catch(e){const code=(e as NodeJS.ErrnoException).code??'';if(!['EINVAL','ENOTSUP'].includes(code)&&!(process.platform==='win32'&&['EPERM','EISDIR','EACCES'].includes(code)))throw e;}
  finally{await fd?.close();}
}

/** One controller per running instance. Commit the selection only after reading the copy back.
 * A post-rename failure leaves the same candidate available for a durability retry. */
export class RecoverySelection {
  private pending?:string;
  private busy=false;
  constructor(private base:string,private current:string,private sync=syncDirectory){}
  async activate(source:TaskRepository):Promise<string> {
    if(this.busy)throw new Error('恢复正在进行。');
    if(!source.readOnly || source.directory!==path.join(this.current,'tasks-v1'))throw new Error('仅可从当前受保护的任务空间恢复。');
    this.busy=true;
    try{
      const selected=selectedProfile(this.base);
      if(this.pending && selected===this.pending) {await this.sync(this.base);return selected;}
      if(selected!==this.current)throw new Error('恢复选择已改变，请重新启动。');
      const name='recovery-'+randomUUID(), target=path.join(this.base,name);
      await fs.mkdir(target,{mode:0o700});
      const tmp=path.join(this.base,marker+'.tmp-'+randomUUID());
      let renamed=false;
      try{
        const tasks=path.join(target,'tasks-v1');
        const generation=await source.copyVerifiedTo(tasks);
        await this.sync(path.join(tasks,'gen-'+generation));
        await this.sync(tasks);
        await this.sync(target);
        const fd=await fs.open(tmp,'wx',0o600);
        try{await fd.writeFile(JSON.stringify(name));await fd.sync();}finally{await fd.close();}
        await fs.rename(tmp,path.join(this.base,marker));renamed=true;this.pending=target;
        await this.sync(this.base);
        return target;
      }finally{if(!renamed){await fs.rm(tmp,{force:true}).catch(()=>{});await fs.rm(target,{recursive:true,force:true}).catch(()=>{});}}
    }finally{this.busy=false;}
  }
}
