// Isolated AudioWorklet for a 16 kHz derivative AudioContext, never the call output.
class OpiPcmWindow extends AudioWorkletProcessor {
  constructor(options){
    super();
    if(sampleRate!==16000)throw new Error("OPI requires a separate 16 kHz AudioContext");
    this.buffer=new Int16Array(104000);this.used=0;this.start=null;this.sequence=0;this.closed=false;this.awaiting=0;
    this.source=String(options?.processorOptions?.source||"");
    this.origin=Number(options?.processorOptions?.originFrame);
    if(!this.source||!Number.isSafeInteger(this.origin))throw new Error("OPI source and session clock required");
    this.port.onmessage=({data})=>{
      if(data?.type==="ack"&&data.sequence===this.awaiting)this.awaiting=0;
      if(data?.type==="flush"&&!this.closed){
        this.closed=true;
        if(this.used>(this.sequence?8000:0)&&!this.emit(this.used,true))return;
        this.buffer.fill(0);this.used=0;this.port.postMessage({type:"flushed",source:this.source});
      }
      if(data?.type==="abort"){this.closed=true;this.buffer.fill(0);this.used=0;}
    };
  }
  fail(code){
    this.closed=true;this.buffer.fill(0);this.used=0;
    try{this.port.postMessage({type:"error",source:this.source,code});}catch{}
    return false;
  }
  emit(valid,final=false){
    // At most one unacknowledged transferred window per derivative lane.
    // Never wait, spin or apply backpressure to the audio render thread.
    if(this.awaiting)return this.fail("backlog");
    const b=new ArrayBuffer(208044),v=new DataView(b),tag=(o,t)=>{for(let i=0;i<t.length;i++)v.setUint8(o+i,t.charCodeAt(i));};
    tag(0,"RIFF");v.setUint32(4,208036,true);tag(8,"WAVE");tag(12,"fmt ");v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,16000,true);v.setUint32(28,32000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);tag(36,"data");v.setUint32(40,208000,true);
    for(let i=0;i<valid;i++)v.setInt16(44+i*2,this.buffer[i],true);
    const startMs=Math.round((this.start-this.origin)/16);
    const endMs=Math.round((this.start+valid-this.origin)/16);
    if(endMs>startMs){
      this.awaiting=++this.sequence;
      try{this.port.postMessage({type:"window",source:this.source,sequence:this.sequence,startMs,endMs,wav:b,final},[b]);}
      catch{try{new Uint8Array(b).fill(0);}catch{}return this.fail("capture-permission");}
    }else new Uint8Array(b).fill(0);
    if(!final){this.buffer.copyWithin(0,96000,104000);this.buffer.fill(0,8000);this.used=8000;this.start+=96000;}
    return true;
  }
  process(inputs,outputs){
    for(const ch of outputs[0]||[])ch.fill(0);
    if(this.closed)return false;
    const channels=inputs[0]||[];if(!channels.length||!channels[0].length)return true;
    const n=Math.min(...channels.map(c=>c.length));
    if(currentFrame<this.origin)return true;
    if(this.start===null)this.start=currentFrame;
    if(currentFrame!==this.start+this.used)return this.fail("audio-discontinuity");
    let anti=false;
    if(channels.length===2){let l=0,r=0,c=0;for(let i=0;i<n;i++){const a=channels[0][i],b=channels[1][i];l+=a*a;r+=b*b;c+=a*b;}anti=c<-.15*Math.sqrt(l*r);}
    for(let i=0;i<n;i++){
      let x=0;if(anti)x=(channels[0][i]-channels[1][i])/2;else{for(const ch of channels)x+=ch[i];x/=channels.length;}
      x=Number.isFinite(x)?Math.max(-1,Math.min(1,x)):0;
      this.buffer[this.used++]=Math.round(x*(x<0?32768:32767));
      if(this.used===104000&&!this.emit(104000))return false;
    }
    return true;
  }
}
registerProcessor("msi-opi-pcm-window",OpiPcmWindow);
