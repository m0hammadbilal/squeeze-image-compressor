import { createApplication } from '../server/app.ts';
import { cutoff, eventValues, insertSql, pageSize, query, type TrafficEvent } from '../server/metrics.ts';

declare const __SQUEEZE_HOME_HTML__:string;
declare const __SQUEEZE_ADMIN_HTML__:string;

type Value=string|number|null;
interface Statement {
  bind(...values:Value[]):Statement;
  run():Promise<unknown>;
}
interface D1 {
  prepare(sql:string):Statement;
  batch(statements:Statement[]):Promise<{results:Record<string,unknown>[]}[]>;
}
type Env={DB:D1;ASSETS:{fetch:(request:Request)=>Promise<Response>};ADMIN_ACCESS_TOKEN?:string;PUBLIC_ORIGIN?:string;ANALYTICS_RETENTION_DAYS?:string;INDEXABLE?:string};
const apps=new WeakMap<Env,Map<string,ReturnType<typeof createApplication>>>();
let lastPurge=0;
export default {
  fetch(request:Request,env:Env,ctx:{waitUntil:(job:Promise<unknown>)=>void}) {
    const actual=new URL(request.url).origin;
    const origin=env.PUBLIC_ORIGIN?new URL(env.PUBLIC_ORIGIN).origin:actual;
    if(actual!==origin) return new Response('Misdirected request',{status:421});
    let known=apps.get(env);
    if(!known) {known=new Map();apps.set(env,known);}
    let app=known.get(origin);
    if(!app) {
      const sql=(statement:string,...values:Value[])=>env.DB.prepare(statement).bind(...values);
      const record=async (event:TrafficEvent)=>{await sql(insertSql,...eventValues(event)).run();};
      const stats=async(from:number,to:number,page:number)=>{
        const range=[from,to] as const;
        const [count,totals,times,referrers,devices,recent]=await env.DB.batch([
          sql(query.count,...range),sql(query.totals,...range),sql(query.times,...range),sql(query.referrers,...range),
          sql(query.devices,...range),sql(query.recent,...range,pageSize,(page-1)*pageSize)
        ]);
        return {count:count.results[0].value,page,size:pageSize,totals:totals.results[0],times:times.results,
          referrers:referrers.results,devices:devices.results,recent:recent.results};
      };
      async function asset(path:string,head=false) {
        if(path==='/index.html' || path==='/admin.html') {
          return new Response(path==='/index.html'?__SQUEEZE_HOME_HTML__:__SQUEEZE_ADMIN_HTML__,{
            headers:{'Content-Type':'text/html; charset=utf-8'}
          });
        }
        return env.ASSETS.fetch(new Request(origin+path,{method:head?'HEAD':'GET'}));
      }
      app=createApplication({adminToken:env.ADMIN_ACCESS_TOKEN,origin,indexable:env.INDEXABLE!=='false' && origin.startsWith('https://'),record,stats,asset});
      known.set(origin,app);
    }
    if(env.DB && Date.now()-lastPurge>24*60*60_000) {
      lastPurge=Date.now();
      ctx.waitUntil(env.DB.prepare('DELETE FROM events WHERE time<?').bind(cutoff(env.ANALYTICS_RETENTION_DAYS)).run().catch(error=>{
        lastPurge=0;console.error('Analytics retention task failed:',error.name);
      }));
    }
    return app(request);
  }
};
