let ids: {visitor:string;session:string;last:number}|undefined;
function identity() {
  const now=Date.now();
  if(!ids) {
    try {ids=JSON.parse(localStorage.getItem('squeeze-traffic')??'null')??undefined;} catch {}
  }
  if(!ids || typeof ids.visitor!=='string' || !Number.isFinite(ids.last)) ids={visitor:crypto.randomUUID(),session:crypto.randomUUID(),last:now};
  if(now-ids.last>30*60_000) ids.session=crypto.randomUUID();
  ids.last=now;
  try {localStorage.setItem('squeeze-traffic',JSON.stringify(ids));} catch {}
  return {visitor:ids.visitor,session:ids.session};
}
export function event(type: string, data: {id?:string;images?:number;saved?:number}={}) {
  if((import.meta as ImportMeta & {env?:Record<string,string>}).env?.VITE_TELEMETRY==='off') return;
  if((navigator as Navigator & {globalPrivacyControl?:boolean}).globalPrivacyControl || navigator.doNotTrack==='1') return;
  let referrer='';
  try {referrer=new URL(document.referrer).hostname;} catch {}
  if(referrer===location.hostname) referrer='';
  void fetch('/api/event',{method:'POST',keepalive:true,headers:{'Content-Type':'application/json'},
    body:JSON.stringify({id:crypto.randomUUID(),...identity(),type,referrer,...data})}).catch(()=>{});
}
