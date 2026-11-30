export const formats = {
  original: ['Original passthrough', ''], webp: ['WebP', 'webp'], avif: ['AVIF', 'avif'],
  jpeg: ['Browser JPEG', 'jpg'], png: ['Browser PNG', 'png'], mozjpeg: ['MozJPEG', 'jpg'],
  oxipng: ['OxiPNG', 'png'], jxl: ['JPEG XL', 'jxl'], qoi: ['QOI', 'qoi']
} as const;
export type Format = keyof typeof formats;
export type Settings = {
  format: Format; quality: number; effort: number; lossless: boolean; exact: boolean;
  resize: 'none' | 'width' | 'height' | 'percent' | 'box'; width: number; height: number;
  percent: number; locked: boolean; crop: boolean; upscale: boolean; rotate: number;
  method: 'lanczos3' | 'triangle' | 'catrom' | 'mitchell' | 'browserPixelated';
  linear: boolean; alpha: boolean; palette: boolean; colors: number; dither: boolean;
  background: string; target: number; minQuality: number; flatten: boolean;
};
export const defaults: Settings = {
  format:'webp', quality:75, effort:4, lossless:false, exact:false, resize:'width',
  width:2000, height:1200, percent:100, locked:true, crop:false, upscale:false, rotate:0,
  method:'lanczos3', linear:true, alpha:true, palette:false, colors:64, dither:false,
  background:'#ffffff', target:0, minQuality:25, flatten:false
};
export type Preset = { name: string; settings: Settings };
export const builtins: Preset[] = [
  {name:'Website WebP · 2000 px', settings: defaults},
  ...([['Hero',1900,900],['Inner Banner',1900,400],['Product',1200,1200]] as const).flatMap(([name,width,height]) =>
    [false,true].map(crop => ({name: `${name} · ${width} × ${height} ${crop ? 'Crop' : 'Fit'}`,
      settings:{...defaults,resize:'box' as const,width,height,crop}}))),
  {name:'Gallery Max Width · 1600 px', settings:{...defaults,width:1600}}
];
const bounds: Record<string, [number, number]> = {
  quality:[1,100],effort:[0,6],width:[1,16000],height:[1,16000],percent:[1,800],
  colors:[2,256],target:[0,65536],minQuality:[1,100]
};
const choices: Record<string, readonly string[]> = {
  format:Object.keys(formats), resize:['none','width','height','percent','box'],
  method:['lanczos3','triangle','catrom','mitchell','browserPixelated']
};
export function validateSettings(input: unknown): Settings {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid settings');
  const obj = input as Record<string, unknown>;
  for (const [key,value] of Object.entries(obj)) {
    if (!Object.hasOwn(defaults,key)) throw new Error('Unknown setting: '+key);
    const range = bounds[key];
    const valid = range ? typeof value === 'number' && Number.isInteger(value) && value >= range[0] && value <= range[1]
      : choices[key] ? typeof value === 'string' && choices[key].includes(value)
      : key === 'rotate' ? [0,90,180,270].includes(value as number)
      : key === 'background' ? typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
      : typeof value === 'boolean';
    if (!valid) throw new Error('Invalid setting: '+key);
  }
  return {...defaults,...obj};
}
export function validatePreset(input: unknown): Preset {
  const p = input as Preset;
  if (!p || typeof p.name !== 'string' || !p.name.trim() || p.name.trim().length > 80) throw new Error('Preset name must be 1–80 characters');
  return {name:p.name.trim(),settings:validateSettings(p.settings)};
}
export function geometry(width: number, height: number, s: Settings) {
  let sw = width, sh = height, x = 0, y = 0;
  let w = width, h = height;
  if (s.resize === 'box' && s.crop && s.locked) {
    const scale = Math.min(1, s.upscale ? 1 : Math.min(width/s.width,height/s.height));
    w = s.width*scale; h = s.height*scale;
    sw = Math.min(width,height*w/h); sh = Math.min(height,width*h/w);
    x = (width-sw)/2; y = (height-sh)/2;
  } else if (s.resize === 'box' && !s.locked) {
    w = s.upscale ? s.width : Math.min(s.width,width);
    h = s.upscale ? s.height : Math.min(s.height,height);
  } else if (s.resize !== 'none') {
    const factor = s.resize === 'width' ? s.width/width : s.resize === 'height' ? s.height/height
      : s.resize === 'percent' ? s.percent/100 : Math.min(s.width/width,s.height/height);
    const ratio = s.upscale ? factor : Math.min(1,factor);
    w *= ratio; h *= ratio;
  }
  return {x,y,sw,sh,width:Math.max(1,Math.round(w)),height:Math.max(1,Math.round(h))};
}
export const lossy = (s: Settings) => ['webp','avif','jpeg','mozjpeg','jxl'].includes(s.format) && !s.lossless;
export const escapeHtml = (value: string) => value.replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
export const bytes = (n: number) => n >= 1048576 ? (n/1048576).toFixed(2)+' MB' : n >= 1024 ? (n/1024).toFixed(1)+' KB' : n+' B';
