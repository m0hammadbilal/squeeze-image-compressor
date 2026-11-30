import { event } from './telemetry';
import type { Editor, EntryInput } from './editor';

const el=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T;
const files=el<HTMLInputElement>('files'),folder=el<HTMLInputElement>('folder');
let active:Editor|undefined;
let editorPromise:Promise<Editor>|undefined;
let toastTimer=0;
let dragDepth=0;
let adding=Promise.resolve();
const valid=(file:File)=>/^image\//.test(file.type) || /\.(avif|bmp|gif|heic|heif|ico|jpe?g|jxl|png|qoi|tiff?|webp)$/i.test(file.name);
function toast(message:string) {
  const box=el('toast');
  box.textContent=message;box.hidden=false;
  clearTimeout(toastTimer);
  toastTimer=window.setTimeout(()=>box.hidden=true,4200);
}
const choose=(directory=false)=> (directory?folder:files).click();
const ensureEditor=()=>editorPromise??=import('./editor').then(({Editor})=>active=new Editor({
  choose,toast,
  clear:()=>{if(location.hash==='#editor') history.back();else showOpening();}
}));
function showEditor(push:boolean) {
  el<HTMLDetailsElement>('opening-menu').open=false;
  el('opening-menu').hidden=true;
  el('opening').hidden=true;el('editor').hidden=false;
  if(push && location.hash!=='#editor') history.pushState(null,'','#editor');
}
function showOpening() {
  el('opening-menu').hidden=el('folder-open').hidden;
  el('opening').hidden=false;el('editor').hidden=true;active?.visibility(false);
}
window.addEventListener('popstate',()=>{
  if(location.hash==='#editor' && active?.count) {showEditor(false);active.visibility(true);}
  else showOpening();
});
function importEntries(input:EntryInput[]) {
  adding=adding.catch(()=>{}).then(async ()=>{
    const accepted=input.filter(item=>valid(item.file));
    if(!accepted.length) {toast('Choose an image file.');return;}
    if(accepted.length<input.length) toast('Skipped files that are not supported image types.');
    const editor=await ensureEditor();
    showEditor(true);editor.visibility(true);
    editor.add(accepted);
  }).catch(error=>toast(error.message));
}
for(const picker of [files,folder]) picker.addEventListener('change',()=>{
  importEntries(Array.from(picker.files??[],file=>({file,path:file.webkitRelativePath||file.name})));
  picker.value='';
});
el('folder-open').hidden=!('webkitdirectory' in folder);
el('opening-menu').hidden=el('folder-open').hidden;
el('folder-open').onclick=()=>choose(true);
el('drop').onclick=()=>choose();
el('home').onclick=()=>{if(location.hash==='#editor') history.back();else showOpening();};
el('sample').onclick=async ()=>{
  const button=el<HTMLButtonElement>('sample');
  button.disabled=true;
  try {
    const r=await fetch('/sample.jpg');
    if(!r.ok) throw new Error('The sample could not be loaded.');
    importEntries([{file:new File([await r.blob()],'Desert House.jpg',{type:'image/jpeg'}),path:'Desert House.jpg'}]);
  } catch(error) {toast((error as Error).message);}
  finally {button.disabled=false;}
};
function fromEntry(entry:FileSystemEntry,prefix=''):Promise<EntryInput[]> {
  return new Promise((resolve,reject)=>{
    if(entry.isFile) (entry as FileSystemFileEntry).file(file=>resolve([{file,path:prefix+file.name}]),reject);
    else if(entry.isDirectory) {
      const reader=(entry as FileSystemDirectoryEntry).createReader();
      const all:FileSystemEntry[]=[];
      const read=()=>reader.readEntries(entries=>{
        if(entries.length){all.push(...entries);read();}
        else Promise.all(all.map(child=>fromEntry(child,prefix+entry.name+'/'))).then(values=>resolve(values.flat()),reject);
      },reject);
      read();
    } else resolve([]);
  });
}
const dragging=(e:DragEvent)=>e.dataTransfer?.types.includes('Files');
window.addEventListener('dragenter',e=>{if(dragging(e)){e.preventDefault();dragDepth++;document.body.classList.add('dragging');}});
window.addEventListener('dragover',e=>{if(dragging(e)) e.preventDefault();});
window.addEventListener('dragleave',()=>{if(--dragDepth<=0){dragDepth=0;document.body.classList.remove('dragging');}});
window.addEventListener('drop',async e=>{
  if(!dragging(e) || !e.dataTransfer) return;
  e.preventDefault();dragDepth=0;document.body.classList.remove('dragging');
  const list=Array.from(e.dataTransfer.files,file=>({file,path:file.name}));
  const entries=Array.from(e.dataTransfer.items,item=>item.webkitGetAsEntry?.()).filter((entry):entry is FileSystemEntry=>!!entry);
  try {importEntries(entries.some(entry=>entry.isDirectory)?(await Promise.all(entries.map(entry=>fromEntry(entry)))).flat():list);}
  catch {toast('The selected folder could not be read.');}
});
window.addEventListener('paste',e=>{
  const input=Array.from(e.clipboardData?.files??[],file=>({file,path:file.name}));
  if(input.length){e.preventDefault();importEntries(input);}
});
if(location.hash==='#editor') history.replaceState(null,'',location.pathname+location.search);
event('page_view');
