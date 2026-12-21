// Stream lines without retaining arbitrarily large malformed records.
export async function* boundedLines(stream,maxBytes=65536){
  let pieces=[],length=0,dropped=false;
  for await(const item of stream){
    const chunk=Buffer.isBuffer(item)?item:Buffer.from(item);
    let start=0;
    while(start<chunk.length){
      let end=chunk.indexOf(10,start),newline=end!==-1;
      if(!newline)end=chunk.length;
      const part=chunk.subarray(start,end);
      if(!dropped){
        if(length+part.length>maxBytes){dropped=true;pieces=[];length=0;}
        else{pieces.push(Buffer.from(part));length+=part.length;}
      }
      if(newline){
        yield dropped?null:Buffer.concat(pieces,length).toString("utf8").replace(/\r$/,"");
        pieces=[];length=0;dropped=false;
      }
      start=end+(newline?1:0);
    }
  }
  if(dropped||length)yield dropped?null:Buffer.concat(pieces,length).toString("utf8").replace(/\r$/,"");
}
