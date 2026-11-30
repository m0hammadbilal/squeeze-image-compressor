import { bytes,escapeHtml as esc } from './model';
const get=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T;
const from=get<HTMLInputElement>('from'),to=get<HTMLInputElement>('to');
const day=86_400_000;
let page=1,controller:AbortController|undefined;
const date=(time:number)=>new Date(time).toISOString().slice(0,10);
const selectDays=(days:number)=>{
  const now=Date.now();
  from.value=date(now-(days-1)*day);to.value=date(now);
  document.querySelectorAll('button[data-days]').forEach(el=>el.setAttribute('aria-pressed',String(Number((el as HTMLElement).dataset.days)===days)));
};
type LabelVal={label:string;value:number};
const titles:Record<string,string>={pageViews:'Page views',visitors:'Estimated unique visitors',sessions:'Sessions',singles:'Single compressions',batches:'Batch exports',images:'Images processed',downloads:'Downloads',bytesSaved:'Net bytes saved'};
const activities:Record<string,string>={page_view:'Page view',single_export:'Single-file export',batch_export:'Batch export',responsive_export:'Responsive export'};
const fmt=(value:number)=>value.toLocaleString();
const signedBytes=(value:number)=>(value<0?'−':'')+bytes(Math.abs(value));
const breakdown=(rows:LabelVal[])=>rows.length?`<dl>${rows.map(item=>`<div><dt>${esc(item.label)}</dt><dd>${fmt(item.value)}</dd></div>`).join('')}</dl>`:'<p>No page views in this range.</p>';
function visits(rows:LabelVal[]) {
  if(!rows.length) return '<p>No page views in this range.</p>';
  const max=Math.max(1,...rows.map(item=>item.value));
  const map=new Map(rows.map(item=>[item.label,item.value]));
  const days=[];
  for(let t=Date.parse(from.value);t<=Date.parse(to.value);t+=day) {
    const key=date(t),value=map.get(key)??0;
    days.push(`<li><time datetime="${key}">${key}</time><meter max="${max}" value="${value}" aria-label="${key} page views"></meter><span>${fmt(value)}</span></li>`);
  }
  return '<ol class="bar-list">'+days.join('')+'</ol>';
}
async function load() {
  controller?.abort();
  const request=new AbortController();controller=request;
  get('admin-status').textContent='Loading analytics…';
  try {
    const params=new URLSearchParams({from:from.value,to:to.value,page:String(page)});
    const response=await fetch('/api/admin/analytics?'+params,{signal:request.signal,cache:'no-store'});
    if(!response.ok) throw new Error(response.status===400?'Choose a valid range of at most 731 days.':'Analytics are unavailable.');
    const {totals,times,referrers,devices,recent,count,size}=await response.json();
    get('summary').innerHTML=Object.entries(titles).map(([key,label])=>`<div class="admin-card"><p>${label}</p><strong>${key==='bytesSaved'?signedBytes(totals[key]):fmt(totals[key])}</strong></div>`).join('');
    get('times').innerHTML=visits(times);
    get('referrers').innerHTML=breakdown(referrers);
    get('devices').innerHTML=breakdown(devices);
    get('activity').innerHTML=recent.length?`<table><thead><tr><th>Time (UTC)</th><th>Event</th><th>Device</th><th>Images</th><th>Saved</th></tr></thead><tbody>${recent.map((item:{time:number;kind:string;device?:string;images:number;saved:number})=>
      `<tr><td>${new Date(item.time).toISOString().slice(0,16).replace('T',' ')}</td><td>${activities[item.kind]??'Unknown'}</td><td>${esc(item.device??'—')}</td><td>${item.images||'—'}</td><td>${item.images?signedBytes(item.saved):'—'}</td></tr>`).join('')}</tbody></table>`:'<p>No recent activity in this range.</p>';
    get<HTMLButtonElement>('previous').disabled=page===1;
    get<HTMLButtonElement>('next').disabled=page*size>=count;
    get('page').textContent=`Page ${page} of ${Math.max(1,Math.ceil(count/size))}`;
    get('admin-status').textContent='';
  } catch(error) {if(!request.signal.aborted) get('admin-status').textContent=(error as Error).message;}
}
for(const button of document.querySelectorAll<HTMLButtonElement>('button[data-days]')) button.onclick=()=>{selectDays(Number(button.dataset.days));page=1;void load();};
get('range').onsubmit=e=>{e.preventDefault();document.querySelectorAll('button[data-days]').forEach(el=>el.setAttribute('aria-pressed','false'));page=1;void load();};
get('previous').onclick=()=>{page--;void load();};
get('next').onclick=()=>{page++;void load();};
selectDays(30);void load();
