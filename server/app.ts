import { day, type TrafficEvent } from './metrics.ts';

type Services={
  adminToken?:string; origin:string; indexable:boolean; asset:(path:string,head?:boolean)=>Promise<Response>;
  record:(event:TrafficEvent)=>void|Promise<void>; stats:(from:number,to:number,page:number)=>unknown|Promise<unknown>;
};
const security={
  'X-Content-Type-Options':'nosniff','Referrer-Policy':'strict-origin-when-cross-origin','X-Frame-Options':'DENY',
  'Cross-Origin-Opener-Policy':'same-origin',
  'Permissions-Policy':'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy':"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
};
const text=(body:string|null,status=200,type='text/plain; charset=utf-8')=>new Response(body,{status,headers:{'Content-Type':type}});
const html=(body:string|null,status=200)=>text(body,status,'text/html; charset=utf-8');
const json=(body:unknown,status=200)=>Response.json(body,{status});
const xml=(value:string)=>value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
const uuid=(value:unknown):value is string=>typeof value==='string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const eventTypes=new Set(['page_view','single_export','batch_export','responsive_export']);
const assets=/^\/(?:assets\/[a-zA-Z0-9_.-]+|logo\.png|logo-ui\.webp|mark\.png|sample\.jpg|social\.jpg)$/;
const tokenPattern=/^[a-zA-Z0-9_-]{43,128}$/;
const hashToken=async(token:string)=>new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token)));

async function boundedBody(req:Request,max:number) {
  if(Number(req.headers.get('content-length'))>max) throw new Error('Request too large');
  const reader=req.body?.getReader(),decoder=new TextDecoder();
  if(!reader) return '';
  let size=0,result='';
  try {
    while(true) {
      const {done,value}=await reader.read();
      if(done) break;
      size+=value.length;
      if(size>max) {await reader.cancel();throw new Error('Request too large');}
      result+=decoder.decode(value,{stream:true});
    }
  } finally {reader.releaseLock();}
  return result+decoder.decode();
}
function dashboardRange(url:URL) {
  const parse=(key:string)=>{
    const value=url.searchParams.get(key)??'', timestamp=Date.parse(value);
    return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0,10)===value?timestamp:NaN;
  };
  const from=parse('from'),end=parse('to'),page=Number(url.searchParams.get('page')||1);
  if(!Number.isFinite(from)||!Number.isFinite(end)||end<from||end-from>730*day||!Number.isInteger(page)||page<1||page>100_000) return;
  return {from,to:end+day,page};
}
export function createApplication(services:Services) {
  const {adminToken,origin,indexable,asset,record,stats}=services;
  const expectedToken=adminToken && tokenPattern.test(adminToken)?hashToken(adminToken):undefined;
  async function canReadAnalytics(req:Request) {
    const supplied=req.headers.get('X-Squeeze-Admin-Token');
    if(!expectedToken || !supplied || !tokenPattern.test(supplied)) return false;
    const [expected,received]=await Promise.all([expectedToken,hashToken(supplied)]);
    let difference=0;
    for(let i=0;i<expected.length;i++) difference|=expected[i]^received[i];
    return difference===0;
  }
  const metadata=indexable?
    `<link rel="canonical" href="${xml(origin)}/"><meta property="og:url" content="${xml(origin)}/"><meta property="og:image" content="${xml(origin)}/social.jpg"><meta name="twitter:card" content="summary_large_image"><script type="application/ld+json">${JSON.stringify({
      '@context':'https://schema.org','@type':'WebApplication',name:'Squeeze',url:origin+'/',description:'Batch image compressor and comparison tool for WordPress.',applicationCategory:'MultimediaApplication',operatingSystem:'Web browser'
    }).replaceAll('<','\\u003c')}</script>`:'<meta name="robots" content="noindex">';
  let home:Promise<string>|undefined;
  async function event(req:Request) {
    if(req.headers.get('origin')!==origin || !req.headers.get('content-type')?.startsWith('application/json')) return text('Forbidden',403);
    if(req.headers.get('sec-gpc')==='1' || req.headers.get('dnt')==='1') return text(null,204);
    let e;
    try {e=JSON.parse(await boundedBody(req,2048));} catch {return text('Invalid event',400);}
    if(!e || !eventTypes.has(e.type) || !uuid(e.id) || !uuid(e.visitor) || !uuid(e.session)) return text('Invalid event',400);
    const exportEvent=e.type.endsWith('_export');
    const ua=req.headers.get('user-agent')??'';
    const device=/ipad|tablet|android(?!.*mobile)/i.test(ua)?'Tablet':/mobile|iphone/i.test(ua)?'Mobile':'Desktop';
    const referrer=typeof e.referrer==='string' && /^(?=.{3,150}$)[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(e.referrer)?e.referrer.toLowerCase():undefined;
    if(exportEvent && (!Number.isSafeInteger(e.images)|| e.images<1 || e.images>2000 || !Number.isSafeInteger(e.saved) || Math.abs(e.saved)>1e12)) return text('Invalid export',400);
    await record({id:e.id,kind:e.type,visitor:e.visitor,session:e.session,device,referrer:e.type==='page_view'?referrer:undefined,
      images:exportEvent?e.images:0,saved:exportEvent?e.saved:0});
    return text(null,204);
  }
  async function route(req:Request,url:URL) {
    const {method}=req, path=url.pathname;
    if(path==='/api/event' && method==='POST') return event(req);
    if((path==='/admin' || path==='/api/admin/analytics') && method==='GET') {
      if(!await canReadAnalytics(req)) return text('Not found',404);
      if(path==='/admin') return asset('/admin.html');
      const range=dashboardRange(url);
      return range?json(await stats(range.from,range.to,range.page)):json({error:'Choose a valid date range of at most 731 days.'},400);
    }
    if(path==='/auth' || path.startsWith('/auth/')) return text('Not found',404);
    if(method!=='GET' && method!=='HEAD') return text('Method not allowed',405);
    if(path==='/') {
      if(method==='HEAD') return html(null);
      home??=asset('/index.html').then(async response=>{
        if(!response.ok) throw new Error('Client HTML is unavailable.');
        return (await response.text()).replace('<!-- PUBLIC_METADATA -->',metadata);
      }).catch(error=>{home=undefined;throw error;});
      return html(await home);
    }
    if(path==='/robots.txt') return text(indexable?`User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/\nSitemap: ${origin}/sitemap.xml\n`:'User-agent: *\nDisallow: /\n');
    if(path==='/sitemap.xml' && indexable) return text(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${xml(origin)}/</loc></url></urlset>`,200,'application/xml; charset=utf-8');
    if(assets.test(path)) return asset(path,method==='HEAD');
    return text('Not found',404);
  }
  return async (req:Request)=>{
    const url=new URL(req.url);
    let response:Response;
    try {response=await route(req,url);}
    catch(error) {console.error('Request failed:',(error as Error).name);response=text('Request failed',500);}
    const headers=new Headers(response.headers);
    for(const [key,value] of Object.entries(security)) headers.set(key,value);
    if(origin.startsWith('https://')) headers.set('Strict-Transport-Security','max-age=31536000');
    if(url.pathname.startsWith('/auth/') || url.pathname.startsWith('/api/') || url.pathname==='/admin') {
      headers.set('X-Robots-Tag','noindex, nofollow');headers.set('Cache-Control','no-store');
    } else if(url.pathname==='/') {
      headers.set('Cache-Control','no-cache');
    }
    return new Response(req.method==='HEAD'?null:response.body,{status:response.status,headers});
  };
}
