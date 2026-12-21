import {test} from "node:test";
import assert from "node:assert/strict";
import {Readable} from "node:stream";
import {execFileSync} from "node:child_process";
import {boundedLines} from "../src/lines.js";
import {Analyzer,parseLog} from "../src/analyzer.js";
const line=(sec,status=200,duration=50,route="/items")=>JSON.stringify({timestamp:new Date(Date.UTC(2027,0,1,0,0,sec)).toISOString(),route,status,duration_ms:duration});
test("parser rejects PII-prone query strings and invalid fields",()=>{
  for(const s of ["{}",line(0,600),line(0,200,-1),line(0,200,5,"/items?x=1")])assert.throws(()=>parseLog(s));
});
test("windows tolerate late data within configured watermark",()=>{
  const a=new Analyzer({latenessMs:10000});
  assert.deepEqual(a.ingest(line(0)),[]);
  assert.deepEqual(a.ingest(line(65)),[]);
  a.ingest(line(58,500));
  let report=a.ingest(line(71));assert.equal(report[0].requests,2);assert.equal(report[0].errors_5xx,1);
  a.ingest(line(30));assert.equal(a.summary().late_records,1);
});
test("alert thresholds and bounded percentile",()=>{
  const a=new Analyzer({minRequests:3,errorThreshold:.1,latencyThresholdMs:1000});
  a.ingest(line(0,200,50));a.ingest(line(1,500,1600));a.ingest(line(2,200,201));
  const [w]=a.flush();assert.equal(w.p95_upper_bound_ms,3000);assert.deepEqual(w.alerts,["error-rate","latency-upper-bound"]);
});
test("sketch maintains bounded route capacity and count bounds",()=>{
  const a=new Analyzer({routeCapacity:3});
  for(let i=0;i<100;i++)a.ingest(line(0,200,1,"/r"+i));
  for(let i=0;i<150;i++)a.ingest(line(0,200,1,"/hot"));
  const list=a.summary().top_routes_approximate;assert.equal(list.length,3);
  const hot=list.find(r=>r.route==="/hot");assert.ok(hot.minimum_requests<=150 && hot.estimated_requests>=150);
});
test("bounded windows and invalid counters",()=>{
  const a=new Analyzer({windowMs:1000,latenessMs:2000});
  for(let i=0;i<1000;i++)a.ingest(line(i));
  a.ingest("broken");assert.equal(a.summary().invalid_records,1);assert.ok(a.windows.size<=3);
});
test("line reader caps memory and resumes after oversize",async()=>{
  const lines=[];
  for await(const l of boundedLines(Readable.from([Buffer.from("abc\n1234"),Buffer.from("56789\r\nlast")]),5))lines.push(l);
  assert.deepEqual(lines,["abc",null,"last"]);
});
test("CLI sample integration",()=>{
  const result=execFileSync(process.execPath,["src/cli.js","--input","examples/access.ndjson"],{encoding:"utf8"}).trim().split("\n").map(JSON.parse);
  const summary=result.at(-1);assert.equal(summary.requests,6);assert.equal(summary.late_records,1);assert.equal(summary.invalid_records,1);
});
