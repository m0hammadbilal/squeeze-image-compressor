import { escapeHtml as esc, formats, lossy, type Preset, type Settings } from './model';
import { icon } from './icons';

const field=(label:string,html:string)=>`<label class="field"><span>${label}</span>${html}</label>`;
const num=(s:Settings,key:keyof Settings,label:string,min:number,max:number)=>field(label,`<input data-setting="${key}" type="number" min="${min}" max="${max}" step="1" value="${s[key]}">`);
const select=(s:Settings,key:keyof Settings,label:string,options:(readonly [string|number,string])[])=>field(label,`<select data-setting="${key}">${options.map(([value,name])=>`<option value="${value}" ${value===s[key]?'selected':''}>${name}</option>`).join('')}</select>`);
const check=(s:Settings,key:keyof Settings,label:string)=>`<label class="check"><input data-setting="${key}" type="checkbox" ${s[key]?'checked':''}>${label}</label>`;
const group=(html:string)=>`<div class="control-group">${html}</div>`;
const actionIcons:{[name:string]:Parameters<typeof icon>[0]}={'preset-save':'save','preset-update':'refresh','preset-duplicate':'copy','preset-delete':'trash','preset-import':'upload','preset-export':'download',responsive:'archive',srcset:'copy'};
const action=(name:string,label:string)=>`<button type="button" class="button ${name.startsWith('preset-')?'tile':''} ${name==='preset-delete'?'danger':''}" data-action="${name}">${actionIcons[name]?icon(actionIcons[name]):''}<span>${label}</span></button>`;
export type ExportOptions={clean:boolean;prefix:string;folders:boolean;responsive:boolean;lowMemory:boolean};
export function resizePanel(s:Settings,presets:Preset[],preset:string,individual:boolean) {
  const resize=s.resize;
  const controls=select(s,'resize','Resize by',[['width','Width'],['height','Height'],['percent','Percentage'],['box','Bounding box'],['none','Off']])
    +(resize==='box'?'<div class="field-pair">'+num(s,'width','Width (px)',1,16000)+num(s,'height','Height (px)',1,16000)+'</div>':
      resize==='width'?num(s,'width','Maximum width (px)',1,16000):
      resize==='height'?num(s,'height','Maximum height (px)',1,16000):
      resize==='percent'?num(s,'percent','Scale (%)',1,800):'')
    +(resize==='box'?check(s,'locked','Lock aspect ratio')+(s.locked?check(s,'crop','Crop to box ratio'):''):'')
    +(resize!=='none'?check(s,'upscale','Allow Upscale'):'')
    +select(s,'rotate','Rotation',[[0,'None'],[90,'90° clockwise'],[180,'180°'],[270,'90° counterclockwise']]);
  const advanced=resize==='none'?'':select(s,'method','Resampling',[['lanczos3','Lanczos3'],['triangle','Triangle'],['catrom','Catmull–Rom'],['mitchell','Mitchell'],['browserPixelated','Nearest neighbor']])
    +(s.method==='browserPixelated'?'':check(s,'linear','Linear RGB')+check(s,'alpha','Premultiply alpha'));
  return group(field('Preset',`<select id="preset-list">${presets.map(p=>`<option ${p.name===preset?'selected':''}>${esc(p.name)}</option>`).join('')}</select>`)+
    `<span class="sub-label">Actions</span><div class="preset-actions">${action('preset-save','Save as')}${action('preset-update','Update')}${action('preset-duplicate','Duplicate')}${action('preset-delete','Delete')}${action('preset-import','Import')}${action('preset-export','Export')}</div>`+
    `<label class="check"><input type="checkbox" id="individual" ${individual?'checked':''}>Override this image</label>`)
    +(s.format==='original'?group('<p class="notice">Original passthrough preserves the source bytes. Choose an output format to resize.</p>'):
      group(controls)+`<details id="resize-advanced"><summary>Advanced resize</summary>${group(advanced || '<p class="notice">Enable resize to choose resampling.</p>')}</details>`);
}
export function formatPanel(s:Settings) {
  const quality=lossy(s) ? field('Quality <output id="quality-value">'+s.quality+'</output>',`<input aria-label="Quality" data-setting="quality" type="range" min="1" max="100" value="${s.quality}">`) : '';
  const codec=s.format==='webp'?check(s,'lossless','Lossless')+num(s,'effort','Effort',0,6)+(s.lossless?check(s,'exact','Preserve transparent RGB')+(s.exact?'<p class="notice">Preserves hidden RGB from still PNG and WebP files. Rotate, crop, and nearest-neighbor resize can discard it.</p>':''):'')
    : ['jpeg','mozjpeg'].includes(s.format)?field('JPEG background',`<input type="color" data-setting="background" value="${s.background}">`):'';
  return group(select(s,'format','Output format',Object.entries(formats).map(([value,[label]])=>[value,label]))+quality+codec)
    +(s.format==='original'?'':group(check(s,'flatten','Export first frame of animations')+check(s,'palette','Reduce palette')
      +(s.palette?num(s,'colors','Colors',2,256)+check(s,'dither','Ordered dithering'):''))
      +(lossy(s)?`<details id="target-advanced"><summary>Target file size</summary>${group(num(s,'target','Target (KB, 0 to disable)',0,65536)
        +(s.target?num(s,'minQuality','Minimum quality',1,100)+'<p class="notice">Squeeze adjusts quality within this range and keeps the selected dimensions.</p>':''))}</details>`:''));
}
export function exportPanel(s:Settings,ex:ExportOptions,srcset:string) {
  const option=(key:keyof ExportOptions,label:string)=>`<label class="check"><input data-export="${key}" type="checkbox" ${ex[key]?'checked':''}>${label}</label>`;
  return group(field('Project prefix',`<input data-export="prefix" maxlength="60" value="${esc(ex.prefix)}">`)+option('clean','Clean up filenames')+option('folders','Preserve folder structure in ZIP')
   +(s.format!=='original'?option('responsive','Responsive widths (480, 768, 1200, 1920 px)'):'')
   +option('lowMemory','Low Memory mode (one worker)'))
   +(ex.responsive?group(action('responsive','Download responsive ZIP')+action('srcset','Copy srcset')+
     (srcset?'<p class="notice">'+esc(srcset)+'</p>':'<p class="notice">Generate responsive files to create the srcset.</p>')):'');
}
