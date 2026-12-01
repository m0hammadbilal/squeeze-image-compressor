import { builtins, bytes, defaults, escapeHtml as esc, formats, validatePreset, validateSettings, type Preset, type Settings } from './model';
import { Pool, type Result } from './pool';
import { exportPanel, formatPanel, resizePanel, type ExportOptions } from './settings';
import { download, names, outputName, zip } from './export';
import { icon } from './icons';
import { event } from './telemetry';

export type EntryInput={file:File;path:string};
type Entry=EntryInput & {
  id:string; selected:boolean; settings?:Settings; result?:Result; key?:string; progress?:number; thumb?:string;
  state:'Waiting'|'Processing'|'Ready'|'Failed'|'Cancelled'; error?:string;
};
type Hooks={choose:(folder?:boolean)=>void;toast:(message:string)=>void;clear:()=>void};
type Tab='Resize'|'Format'|'Export';
const byId=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T;
const button=(action:string,label:string,options:{kind?:string;graphic?:Parameters<typeof icon>[0];title?:string}={})=>
  `<button type="button" class="button ${options.kind??''}" data-action="${action}" ${options.title?`aria-label="${options.title}" title="${options.title}"`:''}>${options.graphic?icon(options.graphic):''}${label}</button>`;
const close=`<form method="dialog"><button class="close icon-button" aria-label="Close">${icon('x')}</button></form>`;
const defaultExport={clean:false,prefix:'',folders:false,responsive:false,lowMemory:false};
function load<T>(key:string,fallback:T):T {
  try {return JSON.parse(localStorage.getItem('squeeze-'+key)??'null')??fallback;} catch {return fallback;}
}
function save(key:string,value:unknown) {try {localStorage.setItem('squeeze-'+key,JSON.stringify(value));} catch {}}

export class Editor {
  private entries:Entry[]=[];
  private index=0;
  private pool=new Pool();
  private custom:Preset[]=[];
  private preset=builtins[0].name;
  private settings:Settings={...defaults};
  private ex:ExportOptions={...defaultExport};
  private reference?:Settings;
  private ab=false;
  private aResult?:Result;
  private tab:Tab='Resize';
  private panel=innerWidth>800;
  private page=0;
  private shown=false;
  private batch=false;
  private batchToken=0;
  private version=0;
  private timer=0;
  private srcset='';
  private split=50;
  private zoom=0;
  private pan={x:0,y:0};
  private boxWidth=1;
  private boxHeight=1;
  private stageKey='';
  private visibleBlobs:(Blob|undefined)[]=[];
  private urls:string[]=[];
  private thumbEls=new Map<string,HTMLButtonElement>();
  private thumbQueue:Promise<void>=Promise.resolve();
  private hooks:Hooks;
  constructor(hooks:Hooks) {
    this.hooks=hooks;
    try {this.custom=load<unknown[]>('presets',[]).map(validatePreset);} catch {}
    const recent=load<{preset:string;settings:Settings}|null>('recent',null);
    try {if(recent) {this.settings=validateSettings(recent.settings);this.preset=recent.preset;}} catch {}
    this.ex={...defaultExport,...load('export',{})};
    this.pool.setSize(this.ex.lowMemory?1:2);
    byId('editor-header').innerHTML=`<div class="file-tools">${button('add','<span>Add<span class="wide"> Images</span></span>',{kind:'primary',graphic:'plus',title:'Add Images'})}
      ${button('folder','Folder',{kind:'optional',graphic:'folder'})}${button('queue','<span id="queue-count">1 file</span>',{graphic:'files'})}</div>
      <div class="compare-tools"><div class="segmented" aria-label="Comparison mode"><button data-action="original-view" aria-pressed="true">Original</button><button data-action="ab" aria-pressed="false">A/B</button></div>
      ${button('settings','',{graphic:'settings',title:'Settings'})}</div>`;
    byId('editor').innerHTML=`
      <div class="workspace">
        <div class="stage" id="stage">
          <div class="viewport" id="viewport"><div class="compare-box" id="compare-box"><div class="layer after" id="layer-after"></div><div class="layer before" id="layer-before"></div><div tabindex="0" role="slider" aria-label="Comparison split" aria-valuemin="0" aria-valuemax="100" aria-valuenow="50" class="comparison" id="handle"><span>${icon('compare')}</span></div></div></div>
          <div id="empty-stage" class="empty-stage"></div><div class="comparison-labels" id="comparison-labels"><span id="before-label">Original</span><span id="after-label">Output</span></div>
          <button type="button" class="stage-arrow prev" data-action="prev-image" aria-label="Previous image" hidden>${icon('left')}</button><button type="button" class="stage-arrow next" data-action="next-image" aria-label="Next image" hidden>${icon('right')}</button>
          <div class="segmented zoom" aria-label="Zoom"><button data-action="fit" aria-pressed="true">Fit</button><button data-action="actual" aria-pressed="false">100%</button></div>
        </div>
      </div>
      <section class="gallery" id="gallery" aria-label="Image gallery" hidden>
        <div class="gallery-head"><span class="gallery-title" id="gallery-title"></span><span class="gallery-status" id="gallery-status"></span></div>
        <div class="gallery-body"><button type="button" class="gallery-arrow" data-action="gallery-prev" aria-label="Scroll thumbnails left">${icon('left')}</button><div class="gallery-track" id="gallery-track"></div><button type="button" class="gallery-arrow" data-action="gallery-next" aria-label="Scroll thumbnails right">${icon('right')}</button></div>
      </section>
      <aside class="inspector" id="inspector" aria-label="Settings">
        <div class="tabs" role="tablist" aria-label="Settings categories">${(['Resize','Format','Export'] as const).map(name=>`<button role="tab" id="tab-${name}" aria-controls="panel" data-tab="${name}">${icon(name==='Resize'?'expand':name==='Format'?'image':'download')}<span>${name}</span></button>`).join('')}${button('settings-close','',{graphic:'x',title:'Close settings'})}</div>
        <div class="panel-scroll" id="panel" role="tabpanel" tabindex="0"></div>
      </aside>
      <footer class="editor-footer" id="metrics">
        <div class="source-info"><span class="file-icon">${icon('image')}</span><div class="source-text"><div class="image-label" id="image-label"></div><div class="source-stat" id="source-stat"></div></div></div>
        <div class="toolbar" id="toolbar"></div>
        <div class="export-dock">
          <div class="result-stat" id="result-stat"></div>
          ${button('download','',{kind:'download-icon',graphic:'download',title:'Download'})}
        </div>
      </footer>`;
    byId('editor').insertAdjacentHTML('beforeend',`
      <dialog id="queue-dialog" aria-labelledby="queue-title">${close}<h2 id="queue-title">Images</h2><div class="queue-list" id="queue-list"></div><div class="queue-pages" id="queue-pages"></div><div class="preset-actions queue-actions">${button('select-all','Select all')}${button('select-none','Select none')}${button('folder','Open folder')}${button('clear','New batch')}</div></dialog>
      <dialog id="preset-dialog" aria-labelledby="preset-title">${close}<h2 id="preset-title">Save preset</h2><form id="preset-form" class="control-group"><label class="field">Preset name<input id="preset-name" required maxlength="80"></label><button class="button primary">Save preset</button><p class="notice" id="preset-error" role="status"></p></form></dialog>
      <input type="file" id="preset-file" accept="application/json,.json" hidden>`);
    document.addEventListener('click',e=>this.click(e));
    byId('panel').addEventListener('change',e=>this.change(e));
    byId('panel').addEventListener('input',e=>{
      const input=e.target as HTMLInputElement;
      if(input.dataset.setting==='quality') byId('quality-value').textContent=input.value;
    });
    byId('preset-form').addEventListener('submit',e=>{e.preventDefault();this.savePreset();});
    byId<HTMLInputElement>('preset-file').addEventListener('change',e=>void this.importPreset(e.target as HTMLInputElement));
    byId('queue-list').addEventListener('change',e=>{
      const input=e.target as HTMLInputElement,item=this.entries.find(entry=>entry.id===input.dataset.select);
      if(item) item.selected=input.checked;
      this.renderToolbar();
    });
    new ResizeObserver(()=>this.layout()).observe(byId('stage'));
    const footer=byId('metrics');
    new ResizeObserver(()=>byId('editor').style.setProperty('--editor-footer-height',footer.offsetHeight+'px')).observe(footer);
    byId('gallery-track').addEventListener('scroll',()=>this.galleryArrows(),{passive:true});
    this.setupComparison();
  }
  get count(){return this.entries.length;}
  private get current(){return this.entries[this.index];}
  private get presets(){return [...builtins,...this.custom];}
  private get effective(){return this.current?.settings??this.settings;}
  private fingerprint(entry:Entry){return JSON.stringify(entry.settings??this.settings);}
  add(input:EntryInput[]) {
    const empty=!this.count;
    const created=input.map(entry=>({...entry,id:crypto.randomUUID(),selected:true,state:'Waiting' as const}));
    this.entries.push(...created);
    for(const entry of created) this.makeThumb(entry);
    if(empty) {this.index=0;this.split=50;this.zoom=0;this.pan={x:0,y:0};}
    this.resultsChanged();
    this.refresh();
    // One image: saved as soon as it is compressed. Several: compressed one by one, then a ZIP is saved.
    this.autoSingle=this.count===1;
    if(this.count>1) {clearTimeout(this.autoTimer);this.autoQueued=true;this.autoTimer=window.setTimeout(()=>void this.auto(true),150);}
  }
  private autoSingle=false;
  private autoBusy=false;
  private autoQueued=false;
  private autoTimer=0;
  private async auto(save:boolean) {
    this.autoQueued=false;
    if(this.autoBusy || this.count<2) return;
    this.autoBusy=true;
    try {
      const pending=()=>this.entries.some(item=>!['Failed','Cancelled'].includes(item.state) && (item.state!=='Ready' || item.key!==this.fingerprint(item)));
      while(pending()) if(!await this.process(this.entries.slice())) return;
      if(save) await this.exportBatch(this.entries.slice());
    } catch(error) {this.hooks.toast((error as Error).message);}
    finally {this.autoBusy=false;}
  }
  visibility(visible:boolean) {
    this.shown=visible;
    byId('editor-header').hidden=!visible;
    if(visible) this.refresh();
    else {this.version++;this.pool.cancel(key=>key.startsWith('preview:'));this.setImages(undefined,undefined);}
  }
  private refresh() {
    if(!this.count) return;
    byId('queue-count').textContent=this.count+(this.count===1?' file':' files');
    byId('image-label').innerHTML=esc(this.current.file.name)+(this.count>1?` <small>${this.index+1} / ${this.count}</small>`:'');
    byId('image-label').title=this.current.file.name;
    this.renderPanel();
    this.renderQueue();
    this.renderStage();
    this.renderToolbar();
    if(this.shown) this.schedule();
  }
  private schedule(wait=0) {
    clearTimeout(this.timer);
    this.timer=window.setTimeout(()=>void this.preview(),wait);
  }
  private async preview() {
    const entry=this.current;
    if(!entry || !this.shown) return;
    if(entry.state==='Failed' || entry.state==='Cancelled') return;
    if(this.count>1 && (this.autoBusy || this.autoQueued)) return; // the automatic one-by-one run produces this image
    const version=++this.version;
    const config=entry.settings??this.settings;
    const key=this.fingerprint(entry);
    this.pool.cancel(k=>k.startsWith('preview:'));
    try {
      if(entry.key!==key || !entry.result?.preview || entry.state!=='Ready') {
        if(!this.batch) {entry.state='Processing';entry.error=undefined;}
        this.renderStage();this.renderToolbar();this.renderQueue();
        entry.progress=0;
        const result=await this.pool.run('preview:'+entry.id,entry.file,config,true,undefined,percent=>this.progress(entry,percent));
        if(version!==this.version || this.current!==entry || this.fingerprint(entry)!==key) return;
        this.complete(entry,result,key);
        if(this.autoSingle && this.count===1) {
          this.autoSingle=false;
          download(result.blob,outputName(entry.file.name,this.effective,{...this.ex,folders:false}));
          event('single_export',{images:1,saved:entry.file.size-result.blob.size});
        }
      }
      if(this.ab && this.reference) {
        const a=await this.pool.run('preview:a:'+entry.id,entry.file,this.reference,true);
        if(version===this.version) this.aResult=a;
      }
    } catch(error) {
      if(version!==this.version || (error as Error).name==='AbortError') return;
      if(this.ab && entry.result?.preview) this.hooks.toast('Settings A could not be previewed. '+(error as Error).message);
      else {entry.state='Failed';entry.error=(error as Error).message;}
    }
    if(version===this.version) {this.renderStage();this.renderToolbar();this.renderQueue();}
  }
  private complete(entry:Entry,result:Result,key:string) {
    if(entry.key!==key || !entry.result?.preview || result.preview) entry.result=result;
    entry.key=key;entry.state='Ready';entry.error=undefined;
  }
  private resultsChanged() {this.srcset='';}
  private configurationChanged() {
    this.version++;
    this.pool.cancel(k=>k.startsWith('preview:'));
    if(this.batch) this.stop();
    for(const entry of this.entries) if(entry.key!==this.fingerprint(entry)) {
      entry.state='Waiting';entry.error=undefined;entry.result=undefined;entry.key=undefined;
    }
    this.aResult=undefined;
    this.resultsChanged();
    this.renderStage();this.renderToolbar();this.renderQueue();
    this.schedule(80);
    if(this.count>1) {clearTimeout(this.autoTimer);this.autoQueued=true;this.autoTimer=window.setTimeout(()=>void this.auto(false),500);}
    save('recent',{preset:this.preset,settings:this.settings});
  }
  private renderPanel() {
    byId('inspector').hidden=!this.panel;
    document.querySelector('[data-action=settings]')?.setAttribute('aria-expanded',String(this.panel));
    if(!this.panel || !this.current) return;
    const panel=byId('panel'), scroll=panel.scrollTop;
    const open=new Set([...panel.querySelectorAll('details[open]')].map(item=>item.id));
    const focus=document.activeElement as HTMLElement;
    const focusSelector=focus?.dataset.setting?`[data-setting="${focus.dataset.setting}"]`:focus?.id?'#'+focus.id:'';
    const restoreFocus=panel.contains(focus);
    for(const btn of document.querySelectorAll<HTMLButtonElement>('[data-tab]')) {
      const current=btn.dataset.tab===this.tab;
      btn.setAttribute('aria-selected',String(current));
      btn.tabIndex=current?0:-1;
    }
    panel.setAttribute('aria-labelledby','tab-'+this.tab);
    panel.innerHTML=this.tab==='Resize'?resizePanel(this.effective,this.presets,this.preset,!!this.current.settings):
      this.tab==='Format'?formatPanel(this.effective):exportPanel(this.effective,this.ex,this.srcset);
    for(const id of open) {const item=panel.querySelector<HTMLDetailsElement>('#'+id);if(item) item.open=true;}
    panel.scrollTop=scroll;
    if(restoreFocus && focusSelector) {
      try {panel.querySelector<HTMLElement>(focusSelector)?.focus({preventScroll:true});} catch {}
    }
  }
  private change(event:Event) {
    const element=event.target as HTMLInputElement;
    if(element.dataset.setting) {
      const key=element.dataset.setting as keyof Settings;
      const numeric=typeof this.effective[key]==='number';
      const value=element.type==='checkbox'?element.checked:numeric?Number(element.value):element.value;
      if(numeric && element.value==='') {this.renderPanel();return;}
      try {
        const settings=validateSettings({...this.effective,[key]:value});
        if(this.current.settings) this.current.settings=settings;else this.settings=settings;
        this.configurationChanged();
        if(['format','resize','lossless','exact','palette','method','locked','target'].includes(key)) this.renderPanel();
      } catch(error) {this.hooks.toast((error as Error).message);this.renderPanel();}
    }
    if(element.id==='preset-list') {
      const preset=this.presets.find(p=>p.name===element.value);
      if(preset) {this.preset=preset.name;this.settings={...preset.settings};this.current.settings=undefined;this.configurationChanged();this.renderPanel();}
    }
    if(element.id==='individual') {
      this.current.settings=element.checked?{...this.settings}:undefined;
      this.configurationChanged();this.renderPanel();
    }
    if(element.dataset.export) {
      const key=element.dataset.export as keyof ExportOptions;
      if(key==='prefix') this.ex.prefix=element.value;
      else this.ex[key]=element.checked;
      this.pool.setSize(this.ex.lowMemory?1:2);
      save('export',this.ex);this.resultsChanged();this.renderPanel();
    }
  }
  private renderToolbar() {
    const entry=this.current;
    if(!entry) return;
    const ready=entry.state==='Ready' && !!entry.result;
    const done=this.entries.filter(item=>item.state==='Ready').length;
    const failed=this.entries.filter(item=>item.state==='Failed').length;
    const status=this.batch?`${done} of ${this.count} ready${failed?' · '+failed+' failed':''}` :
      entry.error??(entry.state==='Processing'?'Processing image…':entry.state==='Cancelled'?'Processing cancelled':failed?failed+' failed':'');
    const toolbar=byId('toolbar');
    const was=document.activeElement as HTMLElement;
    const focused=toolbar.contains(was)?was.dataset.action:undefined;
    const shown=this.batch&&this.count>1?'':status; // the gallery header reports batch progress
    toolbar.innerHTML=`<span class="status" title="${esc(shown)}">${esc(shown)}</span>`+
      (this.ab?button('capture-a','Set A'):'')+
      (this.batch?button('cancel','Cancel'):'')+
      (entry.state==='Failed' || entry.state==='Cancelled'?button('retry','Retry'):'')+
      (this.count>1?button('zip-selected','Selected ZIP',{graphic:'archive'}):'');
    const allReady=this.entries.every(item=>item.state==='Ready' && !!item.result);
    document.querySelector<HTMLButtonElement>('[data-action=download]')!.disabled=this.count>1?!allReady||this.batch:!ready;
    toolbar.querySelectorAll<HTMLButtonElement>('[data-action^=zip]').forEach(item=>item.disabled=this.batch);
    const selected=toolbar.querySelector<HTMLButtonElement>('[data-action=zip-selected]');
    if(selected && !this.entries.some(item=>item.selected)) selected.disabled=true;
    if(focused) toolbar.querySelector<HTMLElement>(`[data-action="${focused}"]`)?.focus({preventScroll:true});
    if(byId('announcer').textContent!==status) byId('announcer').textContent=status;
  }
  private renderQueue() {
    this.renderGallery();
    const dlg=byId<HTMLDialogElement>('queue-dialog');
    if(!dlg.open) return;
    const pageSize=7, pages=Math.max(1,Math.ceil(this.count/pageSize));
    this.page=Math.max(0,Math.min(this.page,pages-1));
    const list=byId('queue-list'), was=document.activeElement as HTMLElement;
    const focus=was.dataset.item??was.dataset.select;
    const oldScroll=list.scrollTop;
    list.innerHTML=this.entries.slice(this.page*pageSize,(this.page+1)*pageSize).map(entry=>`
      <div class="queue-item ${entry===this.current?'active':''}">
      <input type="checkbox" data-select="${entry.id}" aria-label="Select ${esc(entry.file.name)} for ZIP" ${entry.selected?'checked':''}>
      <button class="queue-file" data-action="select" data-item="${entry.id}" title="${esc(entry.path)}" ${entry===this.current?'aria-current="true"':''}>${esc(entry.file.name)}</button>
      <span title="${esc(entry.error??entry.state)}">${entry.state}</span>
      </div>`).join('');
    if(focus) list.querySelector<HTMLElement>(`[data-${was.dataset.select?'select':'item'}="${focus}"]`)?.focus({preventScroll:true});
    list.scrollTop=oldScroll;
    byId('queue-pages').innerHTML=button('previous','Previous')+`<span>Page ${this.page+1} of ${pages}</span>`+button('next','Next')+button('remove','Remove current');
    dlg.querySelector<HTMLButtonElement>('[data-action=previous]')!.disabled=!this.page;
    dlg.querySelector<HTMLButtonElement>('[data-action=next]')!.disabled=this.page+1>=pages;
  }
  private setImages(before?:Blob,after?:Blob) {
    if(before===this.visibleBlobs[0] && after===this.visibleBlobs[1]) return;
    this.visibleBlobs=[before,after];
    this.urls.forEach(url=>URL.revokeObjectURL(url));this.urls=[];
    for(const [id,blob] of [['layer-before',before],['layer-after',after]] as const) {
      const layer=byId(id);layer.replaceChildren();
      if(blob) {
        const image=new Image(),url=URL.createObjectURL(blob);
        image.alt='';image.draggable=false;image.decoding='async';image.src=url;
        layer.append(image);this.urls.push(url);
      }
    }
  }
  private renderStage() {
    const entry=this.current;
    if(!entry) return;
    for(const [action,disabled] of [['prev-image',this.index<=0],['next-image',this.index>=this.count-1]] as const) {
      const arrow=document.querySelector<HTMLButtonElement>(`[data-action=${action}]`);
      if(arrow) {arrow.hidden=this.count<2;arrow.disabled=disabled;}
    }
    const r=entry.key===this.fingerprint(entry)?entry.result:undefined;
    const a=this.ab?this.aResult:undefined;
    const reference=this.ab?a?.preview:r?.sourcePreview;
    this.setImages(reference,r?.preview);
    if(r) {this.boxWidth=r.width;this.boxHeight=r.height;}
    byId('handle').hidden=!reference || !r?.preview;
    byId('compare-box').hidden=!r?.preview;
    byId('comparison-labels').hidden=!r?.preview;
    byId('empty-stage').textContent=r?.preview?'':entry.error??'Preparing comparison…';
    const stageKey=entry.id+'-'+(r?r.width+'x'+r.height:'waiting');
    if(this.stageKey!==stageKey){this.stageKey=stageKey;this.layout();}
    const delta=r?(entry.file.size-r.blob.size)/Math.max(1,entry.file.size)*100:0;
    const sourceLabel=a?`<b>${bytes(a.blob.size)}</b> <span>${a.width} × ${a.height}</span>`:
      `<b>${bytes(entry.file.size)}</b> ${r?`<span>${r.sourceWidth} × ${r.sourceHeight}</span>`:''}`;
    byId('source-stat').innerHTML=sourceLabel;
    const percent=Math.abs(delta).toFixed(1)+'%';
    const change=delta===0?'Same size':percent+(delta<0?' larger':' smaller');
    const meta=(parts:(string|undefined)[])=>parts.filter(Boolean).join(' · ');
    byId('before-label').innerHTML=a?`<b>Settings A</b><small>${a.width} × ${a.height} · ${bytes(a.blob.size)}</small>`:
      `<b>Original</b><small>${meta([r?r.sourceWidth+' × '+r.sourceHeight:undefined,bytes(entry.file.size)])}</small>`;
    byId('after-label').innerHTML=r?`<b>${this.ab?'Settings B':delta<0?'Larger':'Compressed'} (${delta<0?'+':''}${Math.abs(delta).toFixed(0)}%)</b><small>${meta([formats[this.effective.format][0],r.width+' × '+r.height,bytes(r.blob.size)])}</small>`:
      `<b>${this.ab?'Settings B':formats[this.effective.format][0]}</b>`;
    byId('result-stat').innerHTML=r?
      `<div class="change-badge ${delta<0?'gain':''}" title="${change}"><span aria-hidden="true">${delta<0?'↑':delta>0?'↓':'='}</span><b aria-hidden="true">${percent}</b><span class="sr-only">${change}</span></div>
       <div class="result-details"><b>${bytes(r.blob.size)}</b><span>${r.width} × ${r.height}</span>${r.metTarget?'':'<span class="target-missed">Target missed</span>'}</div>`:
      '<span class="result-pending">Awaiting output</span>';
  }
  private layout() {
    const stage=byId('stage'), box=byId('compare-box');
    const fit=Math.min(Math.max(1,stage.clientWidth-22)/this.boxWidth,Math.max(1,stage.clientHeight-22)/this.boxHeight,1);
    const w=this.boxWidth*(this.zoom||fit),h=this.boxHeight*(this.zoom||fit);
    this.pan.x=Math.max(-w/2,Math.min(w/2,this.pan.x));this.pan.y=Math.max(-h/2,Math.min(h/2,this.pan.y));
    box.style.width=w+'px';box.style.height=h+'px';box.style.transform=`translate(${this.pan.x}px,${this.pan.y}px)`;
    box.style.setProperty('--split',this.split+'%');
    const handle=byId('handle');handle.setAttribute('aria-valuenow',String(Math.round(this.split)));
    byId('viewport').classList.toggle('mode-pan',!!this.zoom);
    document.querySelector('[data-action=fit]')?.setAttribute('aria-pressed',String(!this.zoom));
    document.querySelector('[data-action=actual]')?.setAttribute('aria-pressed',String(this.zoom===1));
  }
  private setupComparison() {
    const handle=byId('handle'), box=byId('compare-box'), viewport=byId('viewport');
    const shift=(x:number)=>{
      const rect=box.getBoundingClientRect();
      this.split=Math.max(0,Math.min(100,(x-rect.left)/rect.width*100));this.layout();
    };
    handle.addEventListener('pointerdown',e=>{e.stopPropagation();handle.setPointerCapture(e.pointerId);shift(e.clientX);});
    handle.addEventListener('pointermove',e=>{if(handle.hasPointerCapture(e.pointerId)) shift(e.clientX);});
    handle.addEventListener('keydown',e=>{
      const adjustment:{[key:string]:number}={ArrowLeft:-2,ArrowDown:-2,ArrowRight:2,ArrowUp:2,Home:-100,End:100};
      if(!(e.key in adjustment)) return;
      e.preventDefault();this.split=Math.max(0,Math.min(100,this.split+adjustment[e.key]));this.layout();
    });
    let last:{x:number;y:number}|undefined;
    viewport.addEventListener('pointerdown',e=>{if(this.zoom) {viewport.setPointerCapture(e.pointerId);last={x:e.clientX,y:e.clientY};}});
    viewport.addEventListener('pointermove',e=>{
      if(!viewport.hasPointerCapture(e.pointerId) || !last) return;
      this.pan.x+=e.clientX-last.x;this.pan.y+=e.clientY-last.y;last={x:e.clientX,y:e.clientY};this.layout();
    });
    viewport.addEventListener('wheel',e=>{
      if(!this.zoom && !e.ctrlKey) return;
      e.preventDefault();
      if(e.ctrlKey) this.zoom=Math.max(.1,Math.min(4,(this.zoom||box.clientWidth/this.boxWidth)*Math.exp(-e.deltaY*.01)));
      else {this.pan.x-=e.deltaX;this.pan.y-=e.deltaY;}
      this.layout();
    },{passive:false});
    document.querySelector('.tabs')?.addEventListener('keydown',e=>{
      const event=e as KeyboardEvent;
      const tabs:Tab[]=['Resize','Format','Export'];
      if(!['ArrowRight','ArrowLeft','Home','End'].includes(event.key)) return;
      event.preventDefault();
      this.tab=tabs[event.key==='Home'?0:event.key==='End'?2:(tabs.indexOf(this.tab)+(event.key==='ArrowRight'?1:2))%3];
      this.renderPanel();byId('tab-'+this.tab).focus();
    });
  }
  private progress(entry:Entry,percent:number) {
    entry.progress=percent;
    const el=this.thumbEls.get(entry.id);
    if(!el) return;
    el.style.setProperty('--p',String(percent));
    const text=el.querySelector('.ring-text');
    if(text) text.textContent=percent+'%';
    el.querySelector('.ring')?.setAttribute('aria-valuenow',String(percent));
  }
  private dropThumb(entry:Entry) {
    if(entry.thumb) URL.revokeObjectURL(entry.thumb);
    entry.thumb=undefined;
    this.thumbEls.get(entry.id)?.remove();this.thumbEls.delete(entry.id);
  }
  private makeThumb(entry:Entry) {
    // Thumbnails are decoded one at a time at a small size, so a folder of large photos stays light on memory.
    this.thumbQueue=this.thumbQueue.then(async()=>{
      if(!this.entries.includes(entry)) return;
      try {
        const bitmap=await createImageBitmap(entry.file,{resizeWidth:260,resizeQuality:'medium',imageOrientation:'from-image'});
        const surface=document.createElement('canvas');
        surface.width=bitmap.width;surface.height=bitmap.height;
        surface.getContext('2d')!.drawImage(bitmap,0,0);bitmap.close();
        const blob=await new Promise<Blob|null>(resolve=>surface.toBlob(resolve,'image/webp',.82));
        if(blob && this.entries.includes(entry)) entry.thumb=URL.createObjectURL(blob);
      } catch {}
      this.renderGallery();
    });
  }
  private galleryArrows() {
    const track=byId('gallery-track');
    const [prev,next]=Array.from(document.querySelectorAll<HTMLButtonElement>('.gallery-arrow'));
    if(prev) prev.disabled=track.scrollLeft<=2;
    if(next) next.disabled=track.scrollLeft+track.clientWidth>=track.scrollWidth-2;
  }
  private revealThumb() {
    const el=this.current&&this.thumbEls.get(this.current.id),track=byId('gallery-track');
    if(!el) return;
    if(getComputedStyle(track).flexDirection==='column') {
      if(el.offsetTop<track.scrollTop) track.scrollTo({top:Math.max(0,el.offsetTop-6),behavior:'smooth'});
      else if(el.offsetTop+el.offsetHeight>track.scrollTop+track.clientHeight) track.scrollTo({top:el.offsetTop+el.offsetHeight-track.clientHeight+6,behavior:'smooth'});
      return;
    }
    if(el.offsetLeft<track.scrollLeft) track.scrollTo({left:Math.max(0,el.offsetLeft-10),behavior:'smooth'});
    else if(el.offsetLeft+el.offsetWidth>track.scrollLeft+track.clientWidth) track.scrollTo({left:el.offsetLeft+el.offsetWidth-track.clientWidth+10,behavior:'smooth'});
  }
  private renderGallery() {
    const gallery=byId('gallery'),multi=this.count>1;
    gallery.hidden=!multi;
    if(!multi) return;
    const track=byId('gallery-track');
    const ids=new Set(this.entries.map(entry=>entry.id));
    for(const [id,el] of this.thumbEls) if(!ids.has(id)) {el.remove();this.thumbEls.delete(id);}
    const done=this.entries.filter(item=>item.state==='Ready').length,failed=this.entries.filter(item=>item.state==='Failed').length;
    byId('gallery-title').innerHTML=`<span class="gallery-icon">${icon('layers')}</span><b>${this.count} images</b><span class="dot">·</span>${
      (this.batch?`Compressing (${Math.min(done+1,this.count)}/${this.count})`:done===this.count?'All compressed':`${done} of ${this.count} ready`)+(failed?`<span class="dot">·</span>${failed} failed`:'')}`;
    byId('gallery-status').innerHTML=this.batch?'<span class="spinner" aria-hidden="true"></span>Processing one image at a time…':'';
    this.entries.forEach((entry,i)=>{
      let el=this.thumbEls.get(entry.id);
      if(!el) {
        el=document.createElement('button');
        el.type='button';el.className='thumb';el.dataset.action='thumb';el.dataset.item=entry.id;
        this.thumbEls.set(entry.id,el);
      }
      if(track.children[i]!==el) track.insertBefore(el,track.children[i]??null);
      const active=entry===this.current,n=i+1;
      const label=entry.state==='Ready' && entry.result?`${n}. ${bytes(entry.file.size)} → ${bytes(entry.result.blob.size)}`:
        entry.state==='Processing'?`${n}. ${bytes(entry.file.size)} · Compressing…`:
        entry.state==='Failed'?`${n}. Failed`:entry.state==='Cancelled'?`${n}. Cancelled`:`${n}. Queued…`;
      const signature=[label,entry.state,entry.thumb,active,entry.error].join('|');
      if(el.dataset.signature===signature) return;
      el.dataset.signature=signature;
      el.classList.toggle('active',active);
      el.dataset.state=entry.state;
      if(active) el.setAttribute('aria-current','true');else el.removeAttribute('aria-current');
      el.title=entry.file.name+(entry.error?': '+entry.error:'');
      el.setAttribute('aria-label',`${entry.file.name}, ${label.replace(/^\d+\. /,'')}`);
      el.style.setProperty('--p',String(entry.progress??0));
      const badge=entry.state==='Ready'?`<span class="badge done">${icon('check')}</span>`:
        entry.state==='Processing'?`<span class="ring" role="progressbar" aria-label="Compression progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${entry.progress??0}"><svg viewBox="0 0 48 48" aria-hidden="true"><circle class="track" cx="24" cy="24" r="20"/><circle class="arc" cx="24" cy="24" r="20" pathLength="100"/></svg><span class="ring-text">${entry.progress??0}%</span></span>`:
        entry.state==='Failed'?`<span class="badge failed">${icon('alert')}</span>`:`<span class="badge queued">${icon('clock')}</span>`;
      el.innerHTML=`<span class="thumb-img">${entry.thumb?`<img src="${entry.thumb}" alt="" draggable="false">`:`<span class="thumb-empty">${icon('image')}</span>`}${badge}</span><span class="thumb-label">${esc(label)}</span>`;
    });
    this.galleryArrows();
  }
  private select(index:number) {
    this.index=index;this.aResult=undefined;
    this.pan={x:0,y:0};this.zoom=0;this.split=50;
    this.version++;this.pool.cancel(key=>key.startsWith('preview:'));
    this.refresh();this.layout();this.revealThumb();
  }
  private async process(list:Entry[],retryUnavailable=false) {
    if(this.batch) return;
    this.batch=true;
    const token=++this.batchToken;
    const waiting=list.filter(item=>(retryUnavailable || !['Failed','Cancelled'].includes(item.state)) &&
      (item.state!=='Ready' || item.key!==this.fingerprint(item)));
    for(const item of waiting){item.state='Waiting';item.error=undefined;}
    let next=0;
    const worker=async ()=>{
      while(next<waiting.length && token===this.batchToken) {
        const item=waiting[next++],key=this.fingerprint(item);
        item.state='Processing';
        this.renderToolbar();this.renderQueue();
        try {
          item.progress=0;
          const result=await this.pool.run('batch:'+token+':'+item.id,item.file,item.settings??this.settings,false,undefined,percent=>this.progress(item,percent));
          if(this.entries.includes(item) && this.fingerprint(item)===key) this.complete(item,result,key);
        } catch(error) {
          if(!this.entries.includes(item) || item.state!=='Processing') continue;
          const cancelled=(error as Error).name==='AbortError';
          item.state=cancelled?'Cancelled':'Failed';item.error=cancelled?undefined:(error as Error).message;
        }
        this.renderToolbar();this.renderQueue();
        if(item===this.current) this.renderStage();
      }
    };
    await worker(); // images are compressed one at a time, in queue order
    if(token!==this.batchToken) return false;
    this.batch=false;
    this.refresh();
    return true;
  }
  private stop() {
    this.batchToken++;this.batch=false;
    this.pool.cancel(key=>key.startsWith('batch:') || key.startsWith('variant:'));
    for(const item of this.entries) if(item.state==='Waiting' || item.state==='Processing') item.state=item.result?'Ready':'Cancelled';
    this.renderToolbar();this.renderQueue();this.renderStage();
  }
  private async exportBatch(list:Entry[]) {
    if(!list.length || !await this.process(list)) return;
    const completed=list.filter(item=>item.result && item.state==='Ready' && this.entries.includes(item));
    if(!completed.length){this.hooks.toast('No images are ready to export.');return;}
    const unique=names();
    const saved=completed.reduce((sum,item)=>sum+item.file.size-item.result!.blob.size,0);
    const inputs=completed.map(item=>({name:unique(outputName(item.path,item.settings??this.settings,this.ex)),blob:item.result!.blob}));
    download(await zip(inputs),'Squeeze-images.zip');
    event('batch_export',{images:completed.length,saved});
    this.hooks.toast(completed.length===list.length?`Downloaded ${completed.length} image(s).`:`Downloaded ${completed.length} of ${list.length} images. Review failures in Images.`);
  }
  private async responsive() {
    const entry=this.current,s={...this.effective};
    if(!entry?.result || s.format==='original' || this.batch) return;
    this.batch=true;const token=++this.batchToken;
    this.renderToolbar();
    try {
      const widths=[...new Set([480,768,1200,1920].map(width=>Math.min(entry.result!.width,width)))];
      const results:{name:string;blob:Blob;width:number}[]=[];
      for(const width of widths) {
        if(token!==this.batchToken) return;
        const result=await this.pool.run('variant:'+entry.id,entry.file,s,false,width);
        results.push({name:outputName(entry.path,s,this.ex,result.width),blob:result.blob,width:result.width});
      }
      const fallback=results.at(-1)!;
      const set=results.map(item=>item.name.split('/').map(encodeURIComponent).join('/')+' '+item.width+'w').join(', ');
      download(await zip([...results,{name:'srcset.txt',blob:new Blob([set+'\nFallback: '+fallback.name+'\n'],{type:'text/plain'})}]),'Squeeze-responsive.zip');
      this.srcset=set;
      event('responsive_export',{images:results.length,saved:results.reduce((sum,item)=>sum+entry.file.size-item.blob.size,0)});
      this.renderPanel();
    } catch(error) {if((error as Error).name!=='AbortError') this.hooks.toast((error as Error).message);}
    finally {if(token===this.batchToken){this.batch=false;this.renderToolbar();}}
  }
  private openPreset(duplicate=false) {
    const dlg=byId<HTMLDialogElement>('preset-dialog');
    byId<HTMLInputElement>('preset-name').value=duplicate?this.preset+' copy':'';
    byId('preset-error').textContent='';
    dlg.showModal();byId('preset-name').focus();
  }
  private installPreset(preset:Preset) {
    if(this.presets.some(p=>p.name.toLowerCase()===preset.name.toLowerCase())) throw new Error('That preset name is already in use.');
    this.custom.push(preset);save('presets',this.custom);
    this.preset=preset.name;this.settings={...preset.settings};this.current.settings=undefined;
    this.configurationChanged();this.renderPanel();
  }
  private savePreset() {
    try {
      this.installPreset(validatePreset({name:byId<HTMLInputElement>('preset-name').value,settings:this.effective}));
      byId<HTMLDialogElement>('preset-dialog').close();
    } catch(error) {byId('preset-error').textContent=(error as Error).message;}
  }
  private async importPreset(input:HTMLInputElement) {
    const file=input.files?.[0];input.value='';
    if(!file) return;
    try {
      if(file.size>65536) throw new Error('Preset JSON must be 64 KB or smaller.');
      this.installPreset(validatePreset(JSON.parse(await file.text())));
    } catch(error) {this.hooks.toast((error as Error).message);}
  }
  private click(click:MouseEvent) {
    const element=(click.target as HTMLElement).closest<HTMLButtonElement>('button[data-tab],button[data-action]');
    if(!element || !this.shown || !this.current) return;
    if(element.dataset.tab) {this.tab=element.dataset.tab as Tab;this.renderPanel();return;}
    const action=element.dataset.action, entry=this.current;
    const queue=byId<HTMLDialogElement>('queue-dialog');
    switch(action) {
      case 'add':this.hooks.choose();break;
      case 'folder':this.hooks.choose(true);break;
      case 'settings':this.panel=!this.panel;this.renderPanel();break;
      case 'settings-close':this.panel=false;this.renderPanel();document.querySelector<HTMLElement>('[data-action=settings]')?.focus();break;
      case 'queue':this.page=Math.floor(this.index/7);queue.showModal();this.renderQueue();queue.querySelector<HTMLElement>('[aria-current=true]')?.focus();break;
      case 'prev-image':case 'next-image':{const next=this.index+(action==='next-image'?1:-1);if(next>=0&&next<this.count) this.select(next);break;}
      case 'gallery-prev':case 'gallery-next':{const track=byId('gallery-track');track.scrollBy({left:(action==='gallery-next'?1:-1)*track.clientWidth*.8,behavior:'smooth'});break;}
      case 'previous':this.page--;this.renderQueue();break;
      case 'next':this.page++;this.renderQueue();break;
      case 'select':case 'thumb':{const index=this.entries.findIndex(item=>item.id===element.dataset.item);if(index>=0){queue.close();this.select(index);}break;}
      case 'select-all':case 'select-none':for(const item of this.entries) item.selected=action==='select-all';this.renderQueue();this.renderToolbar();break;
      case 'remove': {
        this.pool.cancel(key=>key.includes(entry.id));
        this.dropThumb(entry);
        this.entries.splice(this.index,1);
        if(!this.count){queue.close();this.stop();this.hooks.clear();break;}
        this.select(Math.min(this.index,this.count-1));break;
      }
      case 'clear':
        queue.close();this.stop();this.pool.cancel(()=>true);this.entries.forEach(item=>this.dropThumb(item));this.entries=[];this.thumbEls.clear();byId('gallery-track').replaceChildren();this.aResult=undefined;this.setImages();this.hooks.clear();break;
      case 'original-view':case 'ab':
        this.ab=action==='ab';this.aResult=undefined;
        if(this.ab && !this.reference) this.reference={...this.effective};
        document.querySelector('[data-action=original-view]')?.setAttribute('aria-pressed',String(!this.ab));
        document.querySelector('[data-action=ab]')?.setAttribute('aria-pressed',String(this.ab));
        this.renderStage();this.renderToolbar();this.schedule();break;
      case 'capture-a':this.reference={...this.effective};this.aResult=entry.result;this.renderStage();this.schedule();break;
      case 'fit':case 'actual':this.zoom=action==='fit'?0:1;this.pan={x:0,y:0};this.layout();break;
      case 'retry':entry.state='Waiting';this.schedule();break;
      case 'process':void this.process(this.entries.slice(),true);break;
      case 'cancel':this.stop();break;
      case 'zip-selected':case 'zip-all':
        void this.exportBatch(this.entries.filter(item=>action==='zip-all'||item.selected)).catch(error=>this.hooks.toast(error.message));break;
      case 'download':if(this.count>1) {void this.exportBatch(this.entries.slice()).catch(error=>this.hooks.toast(error.message));break;}
        if(entry.result && entry.state==='Ready') {
        download(entry.result.blob,outputName(entry.file.name,this.effective,{...this.ex,folders:false}));
        event('single_export',{images:1,saved:entry.file.size-entry.result.blob.size});
      }break;
      case 'responsive':void this.responsive();break;
      case 'srcset':if(this.srcset) void navigator.clipboard.writeText(this.srcset).then(()=>this.hooks.toast('Copied srcset.')).catch(()=>this.hooks.toast('Copy the srcset from the Export panel.'));break;
      case 'preset-save':this.openPreset();break;
      case 'preset-duplicate':this.openPreset(true);break;
      case 'preset-import':byId('preset-file').click();break;
      case 'preset-export':download(new Blob([JSON.stringify({name:this.preset,settings:this.effective},null,2)],{type:'application/json'}),'Squeeze-preset.json');break;
      case 'preset-update':case 'preset-delete':{
        const index=this.custom.findIndex(p=>p.name===this.preset);
        if(index<0){this.hooks.toast('Built-in presets can be duplicated or saved as a new preset.');break;}
        if(action==='preset-update') this.custom[index]={name:this.preset,settings:{...this.effective}};
        else {this.custom.splice(index,1);this.preset=builtins[0].name;this.settings={...defaults};entry.settings=undefined;this.configurationChanged();}
        save('presets',this.custom);this.renderPanel();break;
      }
    }
  }
}
