import { BrowserWindow, WebContentsView } from 'electron';
import { checkedUrl } from '../intent';

const MAX_READERS = 12;
const TOP = 120;
type Reader = {
  view: WebContentsView;
  status: 'loading' | 'ready' | 'error';
  reading: boolean;
  url: string;
  title: string;
  revision: number;
  visit: number;
  historyEpoch: number;
  submissionBlocked?: boolean;
  lastReadableUrl?: string;
};

export class Readers {
  private readonly pages = new Map<string, Reader>();
  private tab: string | undefined;
  private attached: WebContentsView | undefined;
  private covered = false;
  private historyEpoch = 0;
  clearHistory(epoch:number){this.historyEpoch=Math.max(this.historyEpoch,epoch);}
  constructor(private readonly win: BrowserWindow) {}
  private get current() { return this.tab ? this.pages.get(this.tab) : undefined; }

  resize() {
    if (!this.attached) return;
    const [width,height] = this.win.getContentSize();
    this.attached.setBounds({x:0,y:TOP,width,height:Math.max(0,height-TOP)});
  }

  private update() {
    const r=this.current;
    const next=r?.reading && r.status!=='error' && !this.covered ? r.view : undefined;
    if(this.attached!==next){
      if(this.attached)this.win.contentView.removeChildView(this.attached);
      this.attached=next;
      if(next)this.win.contentView.addChildView(next);
    }
    this.resize();
    if(this.win.isDestroyed())return;
    const history=r?.view.webContents.navigationHistory;
    this.win.webContents.send('explore:page',{
      tab:this.tab,open:!!r?.reading,status:r?.status,
      url:r?.submissionBlocked?r.lastReadableUrl:r?.url,
      title:r?.title,visit:r?.visit,historyEpoch:r?.historyEpoch,
      error:r?.status==='error',submissionBlocked:!!r?.submissionBlocked,back:history?.canGoBack()??false,
      forward:history?.canGoForward()??false
    });
  }

  select(tab:string){
    this.tab=tab;this.covered=false;this.update();
  }

  cover(on:boolean){
    this.covered=on;this.update();
  }

  exit(){
    const r=this.current;if(r)r.reading=false;
    this.covered=false;this.update();this.win.webContents.focus();
  }

  private make(tab:string):Reader {
    if(this.pages.size>=MAX_READERS)throw new Error('已达到可同时打开的网页数量');
    const view=new WebContentsView({webPreferences:{partition:'persist:grid-search-branches',nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true}});
    const r:Reader={view,reading:false,status:'loading',url:'',title:'',revision:0,visit:0,historyEpoch:this.historyEpoch};
    this.pages.set(tab,r);
    const c=view.webContents;
    const changed=()=>{if(this.tab===tab&&this.pages.get(tab)===r)this.update();};
    const safe=(e:{preventDefault():void;url:string})=>{try{checkedUrl(e.url);}catch{e.preventDefault();}};
    c.on('will-navigate',safe);c.on('will-redirect',safe);
    c.setWindowOpenHandler(()=>({action:'deny'}));
    c.on('before-input-event',(event,input)=>{
      if(input.type!=='keyDown'||!(input.control||input.meta)||this.tab!==tab||!r.reading)return;
      const key=input.key.toLowerCase();
      if(key==='l'){event.preventDefault();this.exit();this.win.webContents.send('explore:focus');}
      if(key==='r'){event.preventDefault();this.move('reload');}
    });
    c.on('did-start-navigation',details=>{
      if(!details.isMainFrame||details.isSameDocument)return;
      try{r.url=checkedUrl(details.url);}catch{return;}
      r.submissionBlocked=false;r.status='loading';r.title='';r.historyEpoch=this.historyEpoch;changed();
    });
    c.on('did-redirect-navigation',details=>{
      if(!details.isMainFrame||details.isSameDocument||r.submissionBlocked)return;
      try{r.url=checkedUrl(details.url);}catch{return;}
      changed();
    });
    // A committed navigation can still be a Chromium error document.
    // Keep the reading shell in loading state until a successful main-frame finish.
    c.on('did-navigate',(_e,url,httpCode)=>{
      try{r.url=checkedUrl(url);}catch{return;}
      if(httpCode>=400){r.status='error';changed();}
    });
    c.on('did-finish-load',()=>{
      if(r.status!=='loading'||c.getURL()!==r.url)return;
      r.status='ready';r.lastReadableUrl=r.url;r.title=c.getTitle();r.visit++;changed();
    });
    c.on('did-navigate-in-page',(_e,url,mainFrame)=>{
      if(!mainFrame)return;
      try{r.url=checkedUrl(url);}catch{return;}
      if(r.status==='ready'){r.lastReadableUrl=r.url;r.historyEpoch=this.historyEpoch;r.title=c.getTitle();r.visit++;changed();}
    });
    c.on('page-title-updated',(_e,title)=>{r.title=title;changed();});
    c.on('did-stop-loading',changed);
    c.on('did-fail-load',(_e,code,_desc,url,mainFrame)=>{
      if(!mainFrame||code===-3||url!==r.url)return;
      r.status='error';changed();
    });
    c.on('render-process-gone',()=>{r.status='error';changed();});
    return r;
  }

  open(raw:string){
    const tab=this.tab;
    if(!tab)throw new Error('请先打开一个标签页');
    const url=checkedUrl(raw), r=this.current??this.make(tab);
    this.covered=false;r.reading=true;
    if(url===r.url&&r.status==='ready'&&r.view.webContents.getURL()===url){
      this.update();r.view.webContents.focus();return;
    }
    r.submissionBlocked=false;r.status='loading';r.url=url;r.title='';r.historyEpoch=this.historyEpoch;
    const revision=++r.revision;
    this.update();
    const c=r.view.webContents;
    void c.loadURL(url).then(()=>{
      if(r.revision!==revision||this.pages.get(tab)!==r||r.status==='error')return;
      r.title=c.getTitle();
      if(this.tab===tab&&r.reading&&!this.covered){this.update();c.focus();}
    }).catch(error=>{
      if(r.revision!==revision||this.pages.get(tab)!==r||String(error).includes('ERR_ABORTED'))return;
      r.status='error';if(this.tab===tab)this.update();
    });
  }

  submissionBlocked(webContentsId:number){
    const r=[...this.pages.values()].find(page=>page.view.webContents.id===webContentsId);
    if(!r)return;
    r.submissionBlocked=true;r.status='error';
    if(this.current===r)this.update();
  }

  original(){
    const r=this.current;
    // Hand off the prior readable address, not the denied form target.
    const url=r?.submissionBlocked?r.lastReadableUrl:r?.url;
    if(!r?.reading||!url)throw new Error('没有可打开的原网页');
    return checkedUrl(url);
  }

  move(which:'back'|'forward'|'reload'){
    const r=this.current;if(!r?.reading)return;
    const c=r.view.webContents, h=c.navigationHistory;
    if(which==='reload'){
      if(r.submissionBlocked){
        if(r.lastReadableUrl)this.open(r.lastReadableUrl);
      }else if(r.status==='error')this.open(r.url);else c.reload();
    }else if(which==='back'&&h.canGoBack())h.goBack();
    else if(which==='forward'&&h.canGoForward())h.goForward();
  }

  close(tab:string){
    const r=this.pages.get(tab);if(!r)return;
    this.pages.delete(tab);
    if(this.tab===tab)this.update();
    r.view.webContents.close();
  }

  dispose(){
    if(this.attached&&!this.win.isDestroyed())this.win.contentView.removeChildView(this.attached);
    this.attached=undefined;
    for(const r of this.pages.values())r.view.webContents.close();
    this.pages.clear();
  }
}
