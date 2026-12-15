const {contextBridge,ipcRenderer}=require('electron');
const calls=['favorites-read','favorites-save','workspace-read','workspace-save','workspace-clear','workspace-copy-draft','workspace-export-drafts','config','keys','intent','open','back','cancel','search','organize','reader-select','reader-close','reader-cover','reader-move','clear-key','history-clear','open-system'];
contextBridge.exposeInMainWorld('gridExplore',{
  ...Object.fromEntries(calls.map(name=>[name,(...args)=>ipcRenderer.invoke('explore:'+name,...args)])),
  onFocus:fn=>ipcRenderer.on('explore:focus',()=>fn()),
  onPage:fn=>ipcRenderer.on('explore:page',(_event,value)=>fn(value))
});
