import type { Settings } from './model';
export type Result = {
  blob:Blob; preview?:Blob; sourcePreview?:Blob; width:number; height:number;
  sourceWidth:number; sourceHeight:number; metTarget:boolean; animation:boolean;
};
type Job = {
  key:string; file:File; settings:Settings; preview:boolean; variant?:number;
  resolve:(r:Result)=>void; reject:(error:Error)=>void; onProgress?:(percent:number)=>void;
};
export class Pool {
  private queue: Job[] = [];
  private running = new Map<Worker,Job>();
  private idle: Worker[] = [];
  private idleTimer=0;
  size=2;
  run(key:string,file:File,settings:Settings,preview=false,variant?:number,onProgress?:(percent:number)=>void) {
    return new Promise<Result>((resolve,reject)=>{
      const job={key,file,settings,preview,variant,resolve,reject,onProgress};
      if(preview) this.queue.unshift(job); else this.queue.push(job);
      this.pump();
    });
  }
  cancel(match:(key:string)=>boolean) {
    const reason=new DOMException('Cancelled','AbortError');
    this.queue=this.queue.filter(job=>{
      if(!match(job.key)) return true;
      job.reject(reason);
      return false;
    });
    for(const [worker,job] of this.running) {
      if(!match(job.key)) continue;
      worker.terminate();
      this.running.delete(worker);
      job.reject(reason);
    }
    this.pump();
  }
  setSize(size:number) {
    this.size=size;
    this.pump();
  }
  private pump() {
    clearTimeout(this.idleTimer);
    while(this.idle.length+this.running.size>this.size && this.idle.length) this.idle.pop()!.terminate();
    while(this.queue.length && this.running.size<this.size) {
      const job=this.queue.shift()!;
      let worker: Worker;
      try {worker=this.idle.pop()??new Worker(new URL('./worker.ts',import.meta.url),{type:'module'});}
      catch(error) {job.reject(error as Error);continue;}
      this.running.set(worker,job);
      const settle=(failure?: Error,result?: Result,broken=false)=>{
        if(!this.running.delete(worker)) return;
        if(broken) worker.terminate(); else this.idle.push(worker);
        if(failure) job.reject(failure); else job.resolve(result!);
        this.pump();
      };
      worker.onmessage=({data})=>data.progress!==undefined?job.onProgress?.(data.progress):data.error?settle(new Error(data.error)):settle(undefined,data.result);
      worker.onerror=()=>settle(new Error('The image worker stopped unexpectedly.'),undefined,true);
      worker.onmessageerror=()=>settle(new Error('Image data could not be transferred.'),undefined,true);
      try {worker.postMessage({file:job.file,settings:job.settings,preview:job.preview,variant:job.variant});}
      catch {settle(new Error('Image data could not be sent to the worker.'),undefined,true);}
    }
    if(!this.running.size && this.idle.length) this.idleTimer=self.setTimeout(()=>{
      for(const worker of this.idle.splice(0)) worker.terminate();
    },15_000);
  }
}
