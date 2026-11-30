export const insertSql='INSERT OR IGNORE INTO events(id,time,kind,visitor,session,device,referrer,images,saved) VALUES (?,?,?,?,?,?,?,?,?)';
export type TrafficEvent={id:string;kind:string;visitor?:string;session?:string;device?:string;referrer?:string;images?:number;saved?:number};
export const eventValues=(e:TrafficEvent)=>[e.id,Date.now(),e.kind,e.visitor??null,e.session??null,e.device??null,e.referrer??null,e.images??0,e.saved??0] as const;
export const pageSize=15;
const reportable="kind IN ('page_view','single_export','batch_export','responsive_export')";
export const query={
  count:`SELECT count(*) AS value FROM events WHERE time>=? AND time<? AND ${reportable}`,
  totals:`SELECT
    count(*) FILTER (WHERE kind='page_view') AS pageViews,
    count(DISTINCT visitor) FILTER (WHERE kind='page_view') AS visitors,
    count(DISTINCT session) FILTER (WHERE kind='page_view') AS sessions,
    count(*) FILTER (WHERE kind='single_export') AS singles,
    count(*) FILTER (WHERE kind='batch_export') AS batches,
    coalesce(sum(images),0) AS images,
    count(*) FILTER (WHERE kind IN ('single_export','batch_export','responsive_export')) AS downloads,
    coalesce(sum(saved),0) AS bytesSaved
    FROM events WHERE time>=? AND time<?`,
  times:"SELECT date(time/1000,'unixepoch') AS label,count(*) AS value FROM events WHERE time>=? AND time<? AND kind='page_view' GROUP BY label ORDER BY label",
  referrers:"SELECT coalesce(nullif(referrer,''),'Direct') AS label,count(*) AS value FROM events WHERE time>=? AND time<? AND kind='page_view' GROUP BY label ORDER BY value DESC,label LIMIT 12",
  devices:"SELECT device AS label,count(*) AS value FROM events WHERE time>=? AND time<? AND kind='page_view' GROUP BY label ORDER BY value DESC",
  recent:`SELECT time,kind,device,images,saved FROM events WHERE time>=? AND time<? AND ${reportable} ORDER BY time DESC,id DESC LIMIT ? OFFSET ?`
};
export const day=86_400_000;
export function cutoff(days?:string) {
  const count=Number(days||180);
  return Date.now()-(Number.isFinite(count)?Math.min(730,Math.max(30,count)):180)*day;
}
