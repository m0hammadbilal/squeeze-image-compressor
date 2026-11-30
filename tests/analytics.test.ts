import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApplication } from '../server/app.ts';

const tmp=mkdtempSync(join(tmpdir(),'squeeze-metrics-'));
process.env.DATABASE_PATH=join(tmp,'events.sqlite');
const {db,record,stats}=await import('../server/db.ts');
after(()=>{db.close();rmSync(tmp,{recursive:true,force:true});});
const origin='http://localhost:4173';
const adminToken=crypto.randomUUID().replaceAll('-','')+crypto.randomUUID().replaceAll('-','');
const app=createApplication({adminToken,origin,indexable:false,record,stats,
  asset:async()=>new Response('<h1>Squeeze</h1><!-- PUBLIC_METADATA -->')});

test('records actual events, counts sessions, respects privacy, and deduplicates event IDs',async()=>{
  const ids={visitor:crypto.randomUUID(),session:crypto.randomUUID()};
  const event=(type:string,values:Record<string,unknown>={},headers:Record<string,string>={})=>{
    const body=JSON.stringify({id:crypto.randomUUID(),...ids,type,...values});
    return app(new Request(origin+'/api/event',{method:'POST',body,headers:{
      'content-type':'application/json',origin,'user-agent':'iPhone Mobile',...headers
    }}));
  };
  const id=crypto.randomUUID();
  assert.equal((await event('page_view',{id,referrer:'example.org'})).status,204);
  assert.equal((await event('page_view',{id,referrer:'example.org'})).status,204);
  assert.equal((await event('page_view',{session:crypto.randomUUID(),referrer:'example.org'})).status,204);
  assert.equal((await event('single_export',{images:1,saved:1000})).status,204);
  assert.equal((await event('responsive_export',{images:2,saved:-100})).status,204);
  assert.equal((await event('page_view',{}, {'sec-gpc':'1'})).status,204);
  assert.equal((await event('page_view',{}, {origin:'https://other.example'})).status,403);
  assert.equal((await event('batch_export',{images:50,saved:2500})).status,204);
  assert.equal((await event('login_start')).status,400);
  const rows=stats(0,Date.now()+60_000,1);
  assert.deepEqual({...rows.totals},{pageViews:2,visitors:1,sessions:2,singles:1,batches:1,images:53,downloads:3,bytesSaved:3400});
  assert.deepEqual(rows.referrers.map(r=>({...r})),[{label:'example.org',value:2}]);
  assert.deepEqual(rows.devices.map(r=>({...r})),[{label:'Mobile',value:2}]);
  assert.equal(rows.count,5);
});
test('guest cannot open the admin page, underlying HTML, or analytics',async()=>{
  for(const route of ['/admin','/api/admin/analytics?from=2026-01-01&to=2026-01-01']) {
    const response=await app(new Request(origin+route,{headers:{'X-Squeeze-Admin-Token':'x'.repeat(64)}}));
    assert.equal(response.status,404);
    assert.equal(response.headers.get('x-robots-tag'),'noindex, nofollow');
    assert.equal((await app(new Request(origin+route,{headers:{'X-Squeeze-Admin-Token':adminToken}}))).status,200);
  }
  assert.equal((await app(new Request(origin+'/admin.html'))).status,404);
});
