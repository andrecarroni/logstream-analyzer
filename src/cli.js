import {createReadStream} from "node:fs";
import {once} from "node:events";
import {parseArgs} from "node:util";
import {boundedLines} from "./lines.js";
import {Analyzer} from "./analyzer.js";

async function main(){
  const {values}=parseArgs({options:{input:{type:"string",short:"i"},window:{type:"string",default:"60"},lateness:{type:"string",default:"120"},routes:{type:"string",default:"20"}},strict:true});
  const a=new Analyzer({windowMs:Number(values.window)*1000,latenessMs:Number(values.lateness)*1000,routeCapacity:Number(values.routes)});
  const stream=values.input?createReadStream(values.input):process.stdin;
  const emit=async records=>{
    for(const record of records)if(!process.stdout.write(JSON.stringify(record)+"\n"))await once(process.stdout,"drain");
  };
  for await(const line of boundedLines(stream))await emit(a.ingest(line));
  await emit(a.flush());await emit([a.summary()]);
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
