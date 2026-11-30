import { createServer, type IncomingMessage } from 'node:http';
import { stat } from 'node:fs/promises';
import { createReadStream, existsSync } from 'node:fs';
import { extname,resolve,sep } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createApplication } from './app.ts';
import { record, stats } from './db.ts';

const port=Number(process.env.PORT||4173);
const host=process.env.BIND_HOST||'127.0.0.1';
const originUrl=new URL(process.env.PUBLIC_ORIGIN||'http://localhost:'+port);
if(!['http:','https:'].includes(originUrl.protocol) || originUrl.pathname!=='/' || originUrl.search || originUrl.hash || originUrl.username || originUrl.password) throw new Error('PUBLIC_ORIGIN must be an HTTP(S) origin.');
if(process.env.NODE_ENV==='production' && (!process.env.PUBLIC_ORIGIN || originUrl.protocol!=='https:')) throw new Error('Production requires an HTTPS PUBLIC_ORIGIN.');
const origin=originUrl.origin;
const workerBuild=existsSync('dist/templates/index.html');
const dist=resolve(workerBuild?'dist/client':'dist');
const types:Record<string,string>={
  '.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8',
  '.woff2':'font/woff2','.wasm':'application/wasm','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.webp':'image/webp'
};
async function asset(file:string,head=false) {
  const directory=workerBuild && ['/index.html','/admin.html'].includes(file)?resolve('dist/templates'):dist;
  const filename=resolve(directory,file.slice(1));
  if(!filename.startsWith(directory+sep)) return new Response('Not found',{status:404});
  const info=await stat(filename).catch(()=>null);
  if(!info?.isFile()) return new Response('Not found',{status:404});
  const stream=head?null:Readable.toWeb(createReadStream(filename)) as ReadableStream<Uint8Array>;
  return new Response(stream,{headers:{'Content-Type':types[extname(file)]||'application/octet-stream','Content-Length':String(info.size),
    'Cache-Control':file.startsWith('/assets/')?'public, max-age=31536000, immutable':'public, max-age=300'}});
}
const app=createApplication({adminToken:process.env.ADMIN_ACCESS_TOKEN,origin,indexable:origin.startsWith('https://'),record,stats,asset});
function toRequest(req:IncomingMessage) {
  const url=new URL(req.url??'/',origin);
  if(url.origin!==origin) throw new Error('Invalid request URL');
  const headers=new Headers();
  for(const [key,value] of Object.entries(req.headers)) if(typeof value==='string') headers.set(key,value);
  const method=req.method??'GET';
  const init:RequestInit&{duplex?:'half'}={method,headers};
  if(!['GET','HEAD'].includes(method)){init.body=Readable.toWeb(req) as ReadableStream<Uint8Array>;init.duplex='half';}
  return new Request(url,init);
}
const server=createServer(async (req,res)=>{
  try {
    const response=await app(toRequest(req));
    for(const [key,value] of response.headers) if(key!=='set-cookie') res.setHeader(key,value);
    const cookies=response.headers.getSetCookie();
    if(cookies.length) res.setHeader('Set-Cookie',cookies);
    res.writeHead(response.status);
    if(response.body) await pipeline(Readable.fromWeb(response.body),res);else res.end();
  } catch(error) {
    console.error('HTTP request failed:',(error as Error).name);
    if(!res.headersSent){res.writeHead(400);res.end('Invalid request');}else res.destroy();
  }
});
server.requestTimeout=30_000;
server.listen(port,host,()=>console.log('Squeeze listening at '+origin));
