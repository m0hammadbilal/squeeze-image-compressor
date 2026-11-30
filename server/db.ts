import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { cutoff,eventValues,insertSql,pageSize,query,type TrafficEvent } from './metrics.ts';

const location=resolve(process.env.DATABASE_PATH || 'data/squeeze.sqlite');
mkdirSync(dirname(location),{recursive:true});
export const db=new DatabaseSync(location,{timeout:5000});
db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; CREATE TABLE IF NOT EXISTS migrations (name TEXT PRIMARY KEY) STRICT;');
const dir=new URL('../migrations/',import.meta.url);
for(const name of readdirSync(dir).filter(name=>name.endsWith('.sql')).sort()) {
  db.exec('BEGIN IMMEDIATE');
  try {
    if(!db.prepare('SELECT 1 FROM migrations WHERE name=?').get(name)) {
      db.exec(readFileSync(new URL(name,dir),'utf8'));
      db.prepare('INSERT INTO migrations VALUES (?)').run(name);
    }
    db.exec('COMMIT');
  } catch(error) {db.exec('ROLLBACK');throw error;}
}
const insert=db.prepare(insertSql);
export function record(event:TrafficEvent) {
  insert.run(...eventValues(event));
}
const totals=db.prepare(query.totals);
export function stats(from:number,to:number,page:number) {
  const range=[from,to] as const;
  const count=db.prepare(query.count).get(...range)!.value as number;
  return {
    totals:totals.get(...range),count,page,size:pageSize,
    times:db.prepare(query.times).all(...range),
    referrers:db.prepare(query.referrers).all(...range),
    devices:db.prepare(query.devices).all(...range),
    recent:db.prepare(query.recent).all(...range,pageSize,(page-1)*pageSize)
  };
}
const purge=()=>db.prepare('DELETE FROM events WHERE time<?').run(cutoff(process.env.ANALYTICS_RETENTION_DAYS));
purge();
setInterval(purge,24*60*60_000).unref();
