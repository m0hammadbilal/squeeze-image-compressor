import { test, expect, type Page } from '@playwright/test';
import { existsSync,readFileSync,readdirSync } from 'node:fs';
import { defaults } from '../src/model';

const sample=readFileSync('public/sample.jpg');
const logo=readFileSync('public/mark.png');
const input=(name:string,mimeType:string,buffer:Buffer)=>({name,mimeType,buffer});
const upload=(page:Page,name='example.jpg',type='image/jpeg',data=sample)=>page.locator('#files').setInputFiles(input(name,type,data));
const result=async(page:Page)=>{
  await expect(page.locator('[data-action=download]')).toBeEnabled({timeout:25_000});
  const [saved]=await Promise.all([page.waitForEvent('download'),page.locator('[data-action=download]').click()]);
  return {file:saved.suggestedFilename(),bytes:readFileSync((await saved.path())!)};
};
async function createPng(page:Page,width=116,height=73) {
  const pixels=await page.evaluate(({width,height})=>{
    const c=document.createElement('canvas');c.width=width;c.height=height;
    const x=c.getContext('2d')!;x.fillStyle='#a63d37';x.fillRect(10,10,width-25,height-25);
    x.fillStyle='#325e9d';x.fillRect(23,17,37,36);
    return c.toDataURL().split(',')[1];
  },{width,height});
  return Buffer.from(pixels,'base64');
}
test('guest drops one file, compares actual output and downloads WebP',async({page})=>{
  const errors:string[]=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto('/');
  await expect(page.locator('.drop-art')).toHaveJSProperty('naturalWidth',640);
  await page.screenshot({path:'test-results/opening.png',animations:'disabled'});
  await page.evaluate(data=>{
    const transfer=new DataTransfer();
    transfer.items.add(new File([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],'desert.jpg',{type:'image/jpeg'}));
    document.querySelector('#drop')!.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:transfer}));
  },sample.toString('base64'));
  await expect(page.locator('#metrics')).toContainText('2000 × 1333',{timeout:25_000});
  await expect(page.locator('footer #image-label')).toHaveText('desert.jpg');
  await expect(page.locator('footer .export-dock')).toContainText('smaller');
  await expect(page.locator('#layer-after img')).toHaveJSProperty('naturalWidth',2000);
  const split=page.getByRole('slider',{name:'Comparison split'});
  await split.focus();await split.press('ArrowRight');await expect(split).toHaveAttribute('aria-valuenow','52');
  const point=await split.boundingBox();
  await page.mouse.move(point!.x+1,point!.y+point!.height/2);
  await page.mouse.down();await page.mouse.move(point!.x+67,point!.y+point!.height/2);await page.mouse.up();
  await expect(split).not.toHaveAttribute('aria-valuenow','52');
  await page.screenshot({path:'test-results/editor.png'});
  const output=await result(page);
  expect(output.file).toBe('desert.webp');
  expect(output.bytes.toString('ascii',0,4)).toBe('RIFF');
  expect(output.bytes.toString('ascii',8,12)).toBe('WEBP');
  expect(errors).toEqual([]);
});
test('adding another image unlocks overrides and ZIP download immediately',async({page})=>{
  await page.goto('/');
  await upload(page,'first.png','image/png',logo);
  await expect(page.locator('#metrics')).toContainText('256 × 256',{timeout:25_000});
  // two or more images are compressed one by one and the ZIP is saved automatically
  const [batch]=await Promise.all([page.waitForEvent('download',{timeout:30_000}),upload(page,'first.png','image/png',logo)]);
  await expect(page.getByRole('button',{name:'2 files',exact:true})).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Process batch'})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Batch ZIP'})).toHaveCount(0);
  await page.getByLabel('Override this image').check();
  await expect(page.getByLabel('Override this image')).toBeChecked();
  const {ZipReader,Uint8ArrayReader}=await import('@zip.js/zip.js');
  const zip=new ZipReader(new Uint8ArrayReader(readFileSync((await batch.path())!)));
  expect((await zip.getEntries()).map(entry=>entry.filename)).toEqual(['first.webp','first-2.webp']);
  await zip.close();
});
test('opening batch import keeps each file and private endpoints are inaccessible',async({page,request})=>{
  await page.goto('/');
  await page.locator('#files').setInputFiles([input('first.png','image/png',logo),input('second.png','image/png',logo)]);
  await page.getByRole('button',{name:'2 files',exact:true}).click();
  const queue=page.getByRole('dialog',{name:'Images',exact:true});
  await queue.getByRole('button',{name:'second.png',exact:true}).click();
  const saved=await result(page); // with several images the download button saves one ZIP of all of them
  expect(saved.file).toBe('Squeeze-images.zip');
  const {ZipReader,Uint8ArrayReader}=await import('@zip.js/zip.js');
  const zip=new ZipReader(new Uint8ArrayReader(saved.bytes));
  expect((await zip.getEntries()).map(entry=>entry.filename).sort()).toEqual(['first.webp','second.webp']);
  await zip.close();
  for(const route of ['/admin','/admin.html','/api/admin/analytics','/api/account','/auth/signin','/auth-popup.js']) {
    expect((await request.get(route)).status()).toBe(404);
  }
});
test('every advertised codec downloads its real format and a decoded preview',async({page})=>{
  await page.goto('/');
  const source=await createPng(page);
  await upload(page,'alpha.png','image/png',source);
  await expect(page.getByRole('tab',{name:'Format'})).toBeVisible();
  await page.getByRole('tab',{name:'Format'}).click();
  const options=page.getByLabel('Output format');
  for(const [format,extension,signature,offset] of [
    ['avif','avif','ftyp',4],['jpeg','jpg','ffd8',0],['png','png','89504e47',0],
    ['mozjpeg','jpg','ffd8',0],['oxipng','png','89504e47',0],['jxl','jxl','ff0a',0],
    ['qoi','qoi','qoif',0],['webp','webp','WEBP',8],['original','png','89504e47',0]
  ] as const) {
    await options.selectOption(format);
    const saved=await result(page);
    expect(saved.file).toBe('alpha.'+extension);
    if(['ffd8','89504e47','ff0a'].includes(signature)) expect(saved.bytes.subarray(0,signature.length/2).toString('hex')).toBe(signature);
    else expect(saved.bytes.toString('ascii',offset,offset+signature.length)).toBe(signature);
    await expect(page.locator('#layer-after img')).toHaveJSProperty('naturalWidth',116);
    if(format==='original') expect(saved.bytes).toEqual(source);
  }
});
test('resize preset persists and a responsive ZIP contains matching names and srcset',async({page})=>{
  await page.goto('/');
  await upload(page);
  await page.getByLabel('Maximum width (px)').fill('920');
  await page.getByLabel('Maximum width (px)').blur();
  await page.getByRole('button',{name:'Save as'}).click();
  await page.getByLabel('Preset name').fill('QA preset');
  await page.getByRole('button',{name:'Save preset',exact:true}).click();
  await expect(page.locator('#metrics')).toContainText('920 × 613',{timeout:25_000});
  await page.reload();await upload(page);
  await expect(page.getByRole('combobox',{name:'Preset',exact:true})).toHaveValue('QA preset');
  await expect(page.locator('#metrics')).toContainText('920 × 613',{timeout:25_000});
  await page.getByRole('tab',{name:'Export'}).click();
  await page.getByLabel('Responsive widths').check();
  const [saved]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'Download responsive ZIP'}).click()]);
  const {ZipReader,Uint8ArrayReader,TextWriter}=await import('@zip.js/zip.js');
  const reader=new ZipReader(new Uint8ArrayReader(readFileSync((await saved.path())!)));
  const entries=await reader.getEntries();
  expect(entries.map(item=>item.filename)).toEqual(['example-480w.webp','example-768w.webp','example-920w.webp','srcset.txt']);
  await expect(page.locator('#panel')).toContainText('example-920w.webp 920w');
  const file=entries[3];
  if(!file.directory) expect(await file.getData(new TextWriter())).toContain('example-480w.webp 480w');
  await reader.close();
});
test('animating input requires an explicit choice, reports larger output, and keeps original bytes',async({page})=>{
  const gif=Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7','base64');
  const frame=gif.subarray(19,-1);
  const animated=Buffer.concat([gif.subarray(0,19),frame,frame,gif.subarray(-1)]);
  await page.goto('/');
  await upload(page,'animated.gif','image/gif',animated);
  await expect(page.locator('#empty-stage')).toContainText('Animated image');
  await page.getByRole('tab',{name:'Format'}).click();
  await page.getByLabel('Output format').selectOption('png');
  await page.getByLabel('Export first frame of animations').check();
  await expect(page.locator('#metrics')).toContainText('larger');
  expect((await result(page)).file).toBe('animated.png');
  await page.getByLabel('Output format').selectOption('original');
  const preserved=await result(page);
  expect(preserved.bytes).toEqual(animated);
});
test('cancelling a responsive encode keeps the completed single preview usable',async({page})=>{
  await page.goto('/');
  await upload(page);
  await expect(page.locator('[data-action=download]')).toBeEnabled({timeout:25_000});
  await page.getByRole('tab',{name:'Export'}).click();
  await page.getByLabel('Responsive widths').check();
  await page.getByRole('button',{name:'Download responsive ZIP'}).click();
  await page.getByRole('button',{name:'Cancel',exact:true}).click();
  expect((await result(page)).file).toBe('example.webp');
});
test('editor and settings remain reachable on 320, 390, 768, and 1440 px and in landscape',async({page})=>{
  for(const [width,height] of [[320,568],[390,844],[768,600],[1440,720],[740,360],[1024,440]]) {
    await page.setViewportSize({width,height});
    await page.goto('/');
    const viewport=()=>page.evaluate(()=>{
      const root=document.documentElement,main=document.querySelector('#main')!;
      return [root.scrollWidth-root.clientWidth,root.scrollHeight-root.clientHeight,main.scrollWidth-main.clientWidth,main.scrollHeight-main.clientHeight];
    });
    expect(await viewport(),'overflow at '+width+'x'+height).toEqual([0,0,0,0]);
    await upload(page,'layout.png','image/png',logo);
    await expect(page.locator('[data-action=download]')).toBeEnabled({timeout:25_000});
    expect(await viewport(),'overflow at '+width+'x'+height).toEqual([0,0,0,0]);
    const settings=page.getByRole('button',{name:'Settings',exact:true});
    if(await settings.getAttribute('aria-expanded')==='false') await settings.click();
    await page.getByRole('tab',{name:'Format'}).click();
    await expect(page.getByLabel('Output format')).toBeVisible();
    expect(await viewport(),'overflow at '+width+'x'+height).toEqual([0,0,0,0]);
    if(width<=800) {
      const sheet=await page.locator('#inspector').boundingBox();
      const workspace=await page.locator('.workspace').boundingBox();
      expect(sheet!.x).toBeGreaterThanOrEqual(0);
      expect(sheet!.x+sheet!.width).toBeLessThanOrEqual(width);
      expect(workspace!.width).toBe(width-16); // 8px editor padding on each side
      const download=await page.getByRole('button',{name:'Download',exact:true}).boundingBox();
      expect(sheet!.y+sheet!.height).toBeLessThanOrEqual(download!.y);
    }
    if(width===390) await page.screenshot({path:'test-results/mobile-settings.png'});
    await page.getByRole('button',{name:'Close settings'}).click();
    await expect(settings).toBeFocused();
    expect(await viewport(),'overflow at '+width+'x'+height).toEqual([0,0,0,0]);
  }
});
test('50 mixed jobs exercise real worker bytes, orientation, transparency, corruption and concurrency',async({page})=>{
  await page.goto('/');
  const worker=readdirSync(existsSync('dist/client/assets')?'dist/client/assets':'dist/assets').find(name=>name.startsWith('worker-')&&name.endsWith('.js'))!;
  const png=await createPng(page,50,35);
  // JPEG APP1 with little-endian EXIF orientation 6 (90° clockwise).
  const exif=Buffer.from('ffe1002245786966000049492a0008000000010012010300010000000600000000000000','hex');
  const rotated=Buffer.concat([sample.subarray(0,2),exif,sample.subarray(2)]);
  const output=await page.evaluate(async ({worker,settings,png,jpg,rotated})=>{
    const toFile=(source:string,name:string,type:string)=>new File([Uint8Array.from(atob(source),c=>c.charCodeAt(0))],name,{type});
    const alpha=toFile(png,'duplicate.png','image/png');
    const landscape=toFile(jpg,'landscape.jpg','image/jpeg');
    const portrait=toFile(rotated,'phone.jpg','image/jpeg');
    const broken=new File(['broken'],'bad.png',{type:'image/png'});
    const queue=[landscape,portrait,broken,...Array.from({length:47},()=>alpha)];
    let next=0,active=0,peak=0;
    const result:any[]=[];
    const start=performance.now();
    await Promise.all(Array.from({length:2},async ()=>{
      const w=new Worker('/assets/'+worker,{type:'module'});
      try {
        while(next<queue.length) {
          const index=next++,file=queue[index];
          peak=Math.max(peak,++active);
          const job:any=await new Promise((resolve,reject)=>{
            w.onmessage=e=>{if(e.data.progress!==undefined) return;resolve(e.data);};
            w.onerror=reject;
            w.postMessage({file,settings:file===alpha?{...settings,format:'png'}:settings,preview:false});
          });
          active--;
          if(job.error) {result[index]={error:job.error};continue;}
          const r=job.result;
          result[index]={width:r.width,height:r.height,sourceWidth:r.sourceWidth,sourceHeight:r.sourceHeight,size:r.blob.size,sourceSize:file.size,type:r.blob.type};
          if(index===3) {
            const bitmap=await createImageBitmap(r.blob);
            const c=new OffscreenCanvas(bitmap.width,bitmap.height),ctx=c.getContext('2d')!;
            ctx.drawImage(bitmap,0,0);result[index].transparent=ctx.getImageData(0,0,1,1).data[3]===0;bitmap.close();
          }
        }
      } finally {w.terminate();}
    }));
    return {result,peak,ms:Math.round(performance.now()-start)};
  },{worker,settings:defaults,png:png.toString('base64'),jpg:sample.toString('base64'),rotated:rotated.toString('base64')});
  expect(output.result).toHaveLength(50);
  expect(output.peak).toBe(2);
  expect(output.result[0]).toMatchObject({width:2000,height:1333,type:'image/webp'});
  expect(output.result[1]).toMatchObject({width:2000,height:3000,sourceWidth:2000,sourceHeight:3000});
  expect(output.result[2].error).toBeTruthy();
  expect(output.result[3]).toMatchObject({width:50,height:35,type:'image/png',transparent:true});
  console.log('50 worker jobs completed in '+output.ms+' ms, peak queued worker concurrency '+output.peak);
});
