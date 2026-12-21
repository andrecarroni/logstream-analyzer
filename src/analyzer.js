const BOUNDS=[10,25,50,100,200,300,500,750,1000,1500,3000,5000,10000,30000,60000,300000];
const MAX_LATENCY=BOUNDS.at(-1);
function finiteInteger(x,min,max,name){
  if(!Number.isSafeInteger(x)||x<min||x>max)throw new RangeError(name+" out of range");
}
export function parseLog(line){
  if(typeof line!=="string"||!line.trim())throw new TypeError("invalid or oversized record");
  const value=JSON.parse(line);
  if(!value||typeof value.timestamp!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value.timestamp))throw new Error("explicit ISO timestamp required");
  const timestamp=Date.parse(value.timestamp);
  if(!Number.isFinite(timestamp))throw new Error("invalid timestamp");
  if(!Number.isInteger(value.status)||value.status<100||value.status>599)throw new Error("invalid status");
  if(!Number.isFinite(value.duration_ms)||value.duration_ms<0||value.duration_ms>MAX_LATENCY)throw new Error("invalid duration");
  if(typeof value.route!=="string"||value.route.length>160||!value.route.startsWith("/")||value.route.includes("?")||value.route.includes("#"))throw new Error("use normalized route template without query/fragment");
  return {timestamp,status:value.status,duration:value.duration_ms,route:value.route};
}
class Metrics{
  constructor(){this.total=0;this.errors=0;this.sum=0;this.hist=BOUNDS.map(()=>0);}
  add(log){this.total++;this.errors+=Number(log.status>=500);this.sum+=log.duration;this.hist[BOUNDS.findIndex(b=>log.duration<=b)]++;}
  percentile(p){
    if(!this.total)return null;
    const rank=Math.ceil(this.total*p);let counts=0;
    for(const [i,count] of this.hist.entries()){counts+=count;if(counts>=rank)return BOUNDS[i];}
    return BOUNDS.at(-1);
  }
  report(){
    return {requests:this.total,errors_5xx:this.errors,error_rate:this.total?this.errors/this.total:0,
      average_ms:this.total?this.sum/this.total:null,p95_upper_bound_ms:this.percentile(.95)};
  }
}
// Space-saving heavy hitter sketch. Estimated route counts are upper bounds with bounded error.
class HeavyHitters{
  constructor(capacity){this.capacity=capacity;this.entries=new Map();}
  add(key){
    const item=this.entries.get(key);
    if(item){item.estimate++;return;}
    if(this.entries.size<this.capacity){this.entries.set(key,{estimate:1,error:0});return;}
    const [leastKey,least]=[...this.entries].reduce((a,b)=>a[1].estimate<=b[1].estimate?a:b);
    this.entries.delete(leastKey);this.entries.set(key,{estimate:least.estimate+1,error:least.estimate});
  }
  report(){return [...this.entries].map(([route,v])=>({route,estimated_requests:v.estimate,minimum_requests:v.estimate-v.error})).sort((a,b)=>b.estimated_requests-a.estimated_requests||a.route.localeCompare(b.route));}
}
export class Analyzer{
  constructor({windowMs=60000,latenessMs=120000,routeCapacity=20,minRequests=5,errorThreshold=.05,latencyThresholdMs=1000}={}){
    finiteInteger(windowMs,1000,86400000,"windowMs");finiteInteger(latenessMs,0,100*windowMs,"latenessMs");finiteInteger(routeCapacity,1,200,"routeCapacity");finiteInteger(minRequests,1,100000,"minRequests");
    if(!Number.isFinite(errorThreshold)||errorThreshold<0||errorThreshold>1||!Number.isFinite(latencyThresholdMs)||latencyThresholdMs<0)throw new RangeError("invalid SLO threshold");
    this.options={windowMs,latenessMs,routeCapacity,minRequests,errorThreshold,latencyThresholdMs};
    this.windows=new Map();this.routes=new HeavyHitters(routeCapacity);this.total=new Metrics();
    this.latest=-Infinity;this.invalid=0;this.late=0;
  }
  ingest(line){
    let log;
    try{log=parseLog(line);}catch{this.invalid++;return [];}
    const {windowMs,latenessMs}=this.options;
    let start=Math.floor(log.timestamp/windowMs)*windowMs;
    if(start+windowMs<=this.latest-latenessMs){this.late++;return [];}
    this.latest=Math.max(this.latest,log.timestamp);
    this.total.add(log);this.routes.add(log.route);
    if(!this.windows.has(start))this.windows.set(start,new Metrics());
    this.windows.get(start).add(log);
    return this.flush(this.latest-latenessMs);
  }
  flush(watermark=Infinity){
    const {windowMs,minRequests,errorThreshold,latencyThresholdMs}=this.options;
    const output=[];
    for(const start of [...this.windows.keys()].sort((a,b)=>a-b)){
      if(start+windowMs>watermark)continue;
      const metrics=this.windows.get(start).report();this.windows.delete(start);
      const alerts=[];
      if(metrics.requests>=minRequests){
        if(metrics.error_rate>=errorThreshold)alerts.push("error-rate");
        if(metrics.p95_upper_bound_ms>latencyThresholdMs)alerts.push("latency-upper-bound");
      }
      output.push({type:"window",start:new Date(start).toISOString(),end:new Date(start+windowMs).toISOString(),...metrics,alerts});
    }
    return output;
  }
  summary(){
    return {type:"summary",...this.total.report(),invalid_records:this.invalid,late_records:this.late,
      top_routes_approximate:this.routes.report(),options:this.options};
  }
}
