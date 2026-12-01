import { formats, geometry, lossy, type Settings } from './model';

function canvas(w: number, h: number) {
  const surface = new OffscreenCanvas(w,h);
  const ctx = surface.getContext('2d',{willReadFrequently:true});
  if (!ctx) throw new Error('This browser does not support worker image processing.');
  return {surface,ctx};
}
// Source photos are only decoded by the browser (or a WASM codec), so the cap is generous; large sources are
// downscaled in stages below. The output cap protects the encoders, which hold full RGBA pixels in memory.
const MAX_SOURCE_PIXELS = 400_000_000, MAX_SOURCE_SIDE = 65_535;
const MAX_OUTPUT_PIXELS = 64_000_000, MAX_OUTPUT_SIDE = 32_767;
const STAGE_PIXELS = 24_000_000;
function limit(w: number,h: number) {
  if (w > MAX_SOURCE_SIDE || h > MAX_SOURCE_SIDE || w*h > MAX_SOURCE_PIXELS) throw new Error('This image is larger than 400 megapixels and cannot be processed in the browser.');
}
function outputLimit(w: number,h: number) {
  if (w > MAX_OUTPUT_SIDE || h > MAX_OUTPUT_SIDE || w*h > MAX_OUTPUT_PIXELS) throw new Error('The output would exceed 64 megapixels. Choose a smaller output size.');
}
const label = (u: Uint8Array, i: number, n: number) => String.fromCharCode(...u.subarray(i,i+n));
function animated(buffer: ArrayBuffer) {
  const a = new Uint8Array(buffer), d = new DataView(buffer);
  if (label(a,0,3)==='GIF') {
    const skip = (i: number) => { while (i<a.length && a[i]) i += a[i]+1; return i+1; };
    let i=13+(a[10]&128 ? 3*(2 << (a[10]&7)) : 0), frames=0;
    while(i<a.length) {
      const type=a[i++];
      if(type===0x21) i=skip(i+1);
      else if(type===0x2c && i+9<a.length) {
        if (++frames>1) return true;
        i+=9+(a[i+8]&128 ? 3*(2 << (a[i+8]&7)) : 0);
        i=skip(i+1);
      } else break;
    }
  }
  if (label(a,0,4)==='RIFF' && label(a,8,4)==='WEBP') {
    for(let i=12;i+8<a.length;) {
      if(label(a,i,4)==='ANIM') return true;
      const n=d.getUint32(i+4,true);
      i+=8+n+(n%2);
    }
  }
  if (label(a,1,3)==='PNG') {
    for(let i=8;i+12<=a.length;i+=12+d.getUint32(i)) {
      const kind=label(a,i+4,4);
      if(kind==='acTL') return true;
      if(kind==='IDAT') break;
    }
  }
  if (label(a,4,4)==='ftyp') {
    const end=Math.min(a.length, d.getUint32(0));
    for (let i=8;i+4<=end;i+=4) if(i!==12 && label(a,i,4)==='avis') return true;
  }
  return false;
}
async function decode(file: File, data: ArrayBuffer,exact=false) {
  const a = new Uint8Array(data);
  if(exact && label(a,1,3)==='PNG') return (await import('@jsquash/png/decode.js')).default(data);
  if(exact && label(a,0,4)==='RIFF' && label(a,8,4)==='WEBP') return (await import('@jsquash/webp/decode.js')).default(data);
  if (label(a,0,4)==='qoif') return (await import('@jsquash/qoi/decode.js')).default(data);
  if (/\.jxl$/i.test(file.name) || (a[0]===255 && a[1]===10) || label(a,4,4)==='JXL ') return (await import('@jsquash/jxl/decode.js')).default(data);
  try {return await createImageBitmap(file,{imageOrientation:'from-image'});}
  catch(error) {
    if((error as Error).name==='InvalidStateError' || (error as Error).name==='EncodingError') throw new Error('This image could not be decoded. The file may be damaged or in an unsupported format.');
    throw new Error('The browser ran out of memory decoding this image. Close other tabs and try again.');
  }
}
function quantize(data: ImageData, colors: number, dither: boolean) {
  const histogram = new Map<number, number>();
  const p = data.data;
  for (let i=0;i<p.length;i+=4) {
    if (!p[i+3]) continue;
    const key = ((p[i]>>3)<<10)|((p[i+1]>>3)<<5)|(p[i+2]>>3);
    histogram.set(key,(histogram.get(key)??0)+1);
  }
  const entries = [...histogram].map(([key,count]) => ({rgb:[((key>>10)&31)*255/31,((key>>5)&31)*255/31,(key&31)*255/31],count}));
  if (!entries.length) return;
  let boxes = [entries];
  while (boxes.length < colors) {
    let pick=-1, dimension=0, score=-1;
    boxes.forEach((box,index) => {
      if(box.length<2) return;
      const low=[255,255,255], high=[0,0,0];
      let count=0;
      for(const item of box) {
        count+=item.count;
        for(let c=0;c<3;c++) {low[c]=Math.min(low[c],item.rgb[c]);high[c]=Math.max(high[c],item.rgb[c]);}
      }
      for(let c=0;c<3;c++) {
        const weight=(high[c]-low[c])*Math.sqrt(count);
        if(weight>score) {score=weight;dimension=c;pick=index;}
      }
    });
    if(pick<0) break;
    const box=boxes[pick].sort((a,b)=>a.rgb[dimension]-b.rgb[dimension]);
    const half=box.reduce((sum,item)=>sum+item.count,0)/2;
    let sum=0, split=0;
    do {sum+=box[split++].count;} while(sum<half && split<box.length-1);
    boxes.splice(pick,1,box.slice(0,split),box.slice(split));
  }
  const palette=boxes.map(box => {
    const sums=[0,0,0]; let count=0;
    for(const item of box) {count+=item.count;item.rgb.forEach((value,c)=>sums[c]+=value*item.count);}
    return sums.map(value=>Math.round(value/count));
  });
  const memo=new Int16Array(32768).fill(-1);
  const bayer=[0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5];
  for(let i=0;i<p.length;i+=4) {
    if(!p[i+3]) continue;
    const n=i/4, offset=dither ? (bayer[(Math.floor(n/data.width)%4)*4+(n%data.width)%4]-7.5)*2 : 0;
    const r=Math.min(255,Math.max(0,p[i]+offset))>>3, g=Math.min(255,Math.max(0,p[i+1]+offset))>>3, b=Math.min(255,Math.max(0,p[i+2]+offset))>>3;
    const key=(r<<10)|(g<<5)|b;
    if(memo[key]<0) {
      let best=Infinity;
      palette.forEach((color,index)=>{
        const distance=(color[0]-r*255/31)**2+(color[1]-g*255/31)**2+(color[2]-b*255/31)**2;
        if(distance<best){best=distance;memo[key]=index;}
      });
    }
    p.set(palette[memo[key]],i);
  }
}
async function encode(pixels: ImageData, s: Settings, quality: number) {
  const binary = async (promise: Promise<ArrayBuffer>, type: string) => new Blob([await promise],{type});
  switch(s.format) {
    case 'webp': return binary((await import('@jsquash/webp/encode.js')).default(pixels,{quality,method:s.effort,lossless:Number(s.lossless),exact:Number(s.exact)}),'image/webp');
    case 'avif': return binary((await import('@jsquash/avif/encode.js')).default(pixels,{quality,speed:6}),'image/avif');
    case 'mozjpeg': return binary((await import('@jsquash/jpeg/encode.js')).default(pixels,{quality}),'image/jpeg');
    case 'oxipng': return binary((await import('@jsquash/oxipng')).optimise(pixels,{level:2}),'image/png');
    case 'jxl': return binary((await import('@jsquash/jxl/encode.js')).default(pixels,{quality,effort:7}),'image/jxl');
    case 'qoi': return binary((await import('@jsquash/qoi/encode.js')).default(pixels),'image/qoi');
    default: {
      const type=s.format==='jpeg'?'image/jpeg':'image/png';
      const {surface,ctx}=canvas(pixels.width,pixels.height);
      ctx.putImageData(pixels,0,0);
      const output=await surface.convertToBlob({type,quality:quality/100});
      if(output.type!==type) throw new Error('This browser cannot encode '+formats[s.format][0]+'.');
      return output;
    }
  }
}
async function renderDecoded(blob: Blob, s: Settings) {
  if(s.format==='qoi' || s.format==='jxl') {
    const codec=s.format==='qoi' ? await import('@jsquash/qoi/decode.js') : await import('@jsquash/jxl/decode.js');
    const pixels=await codec.default(await blob.arrayBuffer());
    const {surface,ctx}=canvas(pixels.width,pixels.height);
    ctx.putImageData(pixels,0,0);
    return surface.convertToBlob();
  }
  try {
    const bitmap=await createImageBitmap(blob);
    bitmap.close();
    return blob;
  } catch (error) {
    if(s.format!=='avif') throw error;
    const pixels=await (await import('@jsquash/avif/decode.js')).default(await blob.arrayBuffer());
    if(!pixels) throw error;
    const {surface,ctx}=canvas(pixels.width,pixels.height);
    ctx.putImageData(pixels,0,0);
    return surface.convertToBlob();
  }
}
const progress = (value: number) => self.postMessage({progress:Math.round(value)});
async function processImage(file: File,s: Settings,preview: boolean,variant?: number) {
  progress(3);
  if(file.size>400_000_000) throw new Error('Files over 400 MB are too large to process.');
  const buffer=await file.arrayBuffer();
  progress(8);
  const animation=animated(buffer);
  if(animation && s.format!=='original' && !s.flatten) throw new Error('Animated image. Choose Original passthrough or enable first-frame export.');
  const preserve=s.format==='webp' && s.lossless && s.exact && !animation;
  const src=await decode(file,buffer,preserve);
  progress(30);
  const sourceWidth=src.width, sourceHeight=src.height;
  try {
    limit(sourceWidth,sourceHeight);
    if(s.format==='original') {
      const originalPreview=preview && src instanceof ImageData ? await renderDecoded(file,{...s,format:/\.qoi$/i.test(file.name)?'qoi':'jxl'}) : file;
      return {blob:file,preview:preview?originalPreview:undefined,sourcePreview:preview?originalPreview:undefined,
        width:sourceWidth,height:sourceHeight,sourceWidth,sourceHeight,animation,metTarget:true};
    }
    const swap=s.rotate===90 || s.rotate===270;
    const w=swap?sourceHeight:sourceWidth,h=swap?sourceWidth:sourceHeight;
    let source: ImageBitmap | OffscreenCanvas;
    if(s.rotate || src instanceof ImageData) {
      const rotated=canvas(w,h);
      if(src instanceof ImageData) {
        const decoded=canvas(sourceWidth,sourceHeight);
        decoded.ctx.putImageData(src,0,0);
        source=decoded.surface;
      } else source=src;
      rotated.ctx.translate(w/2,h/2);
      rotated.ctx.rotate(s.rotate*Math.PI/180);
      rotated.ctx.drawImage(source,-sourceWidth/2,-sourceHeight/2);
      source=rotated.surface;
    } else source=src;
    const g=geometry(w,h,s);
    if(variant && g.width>variant) {
      g.height=Math.max(1,Math.round(g.height*variant/g.width));
      g.width=variant;
    }
    outputLimit(g.width,g.height);
    let cropWidth=Math.max(1,Math.round(g.sw)),cropHeight=Math.max(1,Math.round(g.sh));
    // Very large crops are shrunk in the browser to about twice the output size first, so only a modest
    // pixel buffer is ever read back. The Lanczos (or chosen) resize then runs from that intermediate.
    let stageWidth=cropWidth,stageHeight=cropHeight;
    if(cropWidth*cropHeight>STAGE_PIXELS && (g.width<cropWidth || g.height<cropHeight)) {
      const factor=Math.min(1,Math.max(g.width*2/cropWidth,g.height*2/cropHeight));
      stageWidth=Math.max(g.width,Math.round(cropWidth*factor));
      stageHeight=Math.max(g.height,Math.round(cropHeight*factor));
      stageWidth=Math.min(stageWidth,cropWidth);stageHeight=Math.min(stageHeight,cropHeight);
    }
    const cropped=canvas(stageWidth,stageHeight);
    cropped.ctx.imageSmoothingQuality='high';
    cropped.ctx.drawImage(source,g.x,g.y,g.sw,g.sh,0,0,stageWidth,stageHeight);
    const staged=stageWidth!==cropWidth || stageHeight!==cropHeight;
    cropWidth=stageWidth;cropHeight=stageHeight;
    progress(48);
    const sourcePreview=preview?(s.rotate || src instanceof ImageData || g.x || g.y || staged
      ? await cropped.surface.convertToBlob():file):undefined;
    const direct=preserve && src instanceof ImageData && !s.rotate && !g.x && !g.y && !staged;
    let pixels=direct?src:cropped.ctx.getImageData(0,0,cropWidth,cropHeight);
    if(g.width!==cropWidth || g.height!==cropHeight) {
      if(s.method==='browserPixelated') {
        const scaled=canvas(g.width,g.height);
        scaled.ctx.imageSmoothingEnabled=false;
        scaled.ctx.drawImage(cropped.surface,0,0,g.width,g.height);
        pixels=scaled.ctx.getImageData(0,0,g.width,g.height);
      } else {
        const resize=(await import('@jsquash/resize')).default;
        pixels=await resize(pixels,{width:g.width,height:g.height,method:s.method,
          premultiply:s.alpha && !preserve,linearRGB:s.linear,fitMethod:'stretch'});
      }
    }
    if(s.format==='jpeg' || s.format==='mozjpeg') {
      const flat=canvas(g.width,g.height);
      flat.ctx.putImageData(pixels,0,0);
      flat.ctx.globalCompositeOperation='destination-over';
      flat.ctx.fillStyle=s.background;
      flat.ctx.fillRect(0,0,g.width,g.height);
      pixels=flat.ctx.getImageData(0,0,g.width,g.height);
    }
    progress(65);
    if(s.palette) quantize(pixels,s.colors,s.dither);
    let blob=await encode(pixels,s,s.quality);
    progress(82);
    const target=s.target*1024;
    if(target && lossy(s) && blob.size>target) {
      let low=Math.min(s.quality,s.minQuality), high=s.quality-1;
      let best: Blob|undefined;
      for(let attempt=0;attempt<7 && low<=high;attempt++) {
        const quality=attempt===0?low:Math.ceil((low+high)/2);
        const candidate=await encode(pixels,s,quality);
        progress(82+attempt*2);
        if(candidate.size<=target) {best=candidate;low=quality+1;}
        else {if(!best && candidate.size<blob.size) blob=candidate;high=quality-1;}
      }
      if(best) blob=best;
    }
    progress(96);
    return {blob,preview:preview?await renderDecoded(blob,s):undefined,sourcePreview,
      width:g.width,height:g.height,sourceWidth,sourceHeight,animation,metTarget:!target || !lossy(s) || blob.size<=target};
  } finally {
    if(src instanceof ImageBitmap) src.close();
  }
}
self.onmessage=async ({data})=>{
  try {self.postMessage({result:await processImage(data.file,data.settings,data.preview,data.variant)});}
  catch(error) {self.postMessage({error:error instanceof Error?error.message:'Image processing failed.'});}
};
