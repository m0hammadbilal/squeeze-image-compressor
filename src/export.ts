import { formats, type Settings } from './model.ts';

export function outputName(path:string,settings:Settings,options:{clean:boolean;prefix:string;folders:boolean},variant?:number) {
  const cleanPart=(part:string)=>part.replace(/[\\/:*?"<>|\u0000-\u001f]/g,'-').replace(/^[. ]+|[. ]+$/g,'') || 'image';
  const parts=path.replace(/\\/g,'/').split('/').filter(part=>part && part!=='.' && part!=='..').map(cleanPart);
  const file=parts.pop()||'image';
  const dot=file.lastIndexOf('.');
  const base=dot>0?file.slice(0,dot):file;
  const ext=settings.format==='original' ? (dot>0?file.slice(dot):'') : '.'+formats[settings.format][1];
  const slug=(part:string)=>part.normalize('NFKD').replace(/\p{Diacritic}/gu,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'image';
  const prefix=options.prefix.trim()?(options.clean?slug(options.prefix):cleanPart(options.prefix))+'-':'';
  const output=prefix+(options.clean?slug(base):base)+(variant?'-'+variant+'w':'')+ext;
  return [...(options.folders?parts:[]),output].join('/');
}
export function names() {
  const used=new Set<string>();
  return (path:string)=>{
    const dot=path.lastIndexOf('.');
    const extension=dot>path.lastIndexOf('/')?path.slice(dot):'';
    const base=extension?path.slice(0,dot):path;
    let candidate=path,index=2;
    while(used.has(candidate.toLowerCase())) candidate=base+'-'+index+++extension;
    used.add(candidate.toLowerCase());
    return candidate;
  };
}
export function download(blob:Blob,name:string) {
  const url=URL.createObjectURL(blob);
  const anchor=document.createElement('a');
  anchor.href=url;anchor.download=name;
  document.body.append(anchor);anchor.click();anchor.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30_000);
}
export async function zip(items:{name:string;blob:Blob}[]) {
  const {ZipWriter,BlobWriter,BlobReader,configure}=await import('@zip.js/zip.js');
  configure({useWebWorkers:false});
  const writer=new ZipWriter(new BlobWriter('application/zip'));
  for(const item of items) await writer.add(item.name,new BlobReader(item.blob),{level:0});
  return writer.close();
}
