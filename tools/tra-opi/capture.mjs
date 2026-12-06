// Browser adapter, not wired to the product. Only consumes externally attested tracks.
// No getUserMedia, tabCapture, track.stop(), replaceTrack or modification of call audio.
import {createOpiSession} from "./engine.mjs";

export async function startOpiCapture({binding,sources,getPolicy,subscribePolicy,send,onChange,workletUrl,
  AudioContextImpl=globalThis.AudioContext,AudioWorkletNodeImpl=globalThis.AudioWorkletNode,MediaStreamImpl=globalThis.MediaStream}){
  if(!Array.isArray(sources)||!binding?.explicitStart||typeof getPolicy!=="function"||typeof subscribePolicy!=="function"||!workletUrl)throw Error("capture-permission");
  const input=sources.map(s=>({...s})),nodes=new Map(),seq=new Map(input.map(s=>[s.id,0]));
  const read=()=>{
    const p=getPolicy();
    if(!p||p.callId!==binding.callId||p.tabId!==binding.tabId||p.sessionId!==binding.sessionId||p.callActive!==true||p.captureAuthorized!==true||p.providerAuthorized!==true)return null;
    if(!input.every(s=>s.track?.kind==="audio"&&s.track.readyState==="live"&&typeof s.track.id==="string"&&p.trackIds?.[s.id]===s.track.id))return null;
    return p;
  };
  if(!read())throw Error("capture-permission");
  binding=Object.freeze({...binding});
  const session=createOpiSession({binding,sources:input.map(({track,...s})=>s),getPolicy:read,send,onChange:s=>{if(s.state==="stopped")cleanup();onChange?.(s);}});
  let ctx=null,unsub=null,watch=null,closed=false,started=false;
  const trackEnded=()=>stop("identity-lost");
  function detach(id){
    const lane=nodes.get(id);if(!lane)return;
    nodes.delete(id);lane.work.port.onmessage=null;
    try{lane.work.port.postMessage({type:"abort"});}catch{}
    try{lane.source.disconnect();}catch{}
    try{lane.work.disconnect();}catch{}
  }
  function cleanup(){
    if(closed)return;closed=true;
    if(watch!==null)clearInterval(watch);
    try{unsub?.();}catch{}
    for(const s of input){s.track.removeEventListener("ended",trackEnded);detach(s.id);}
    if(ctx)Promise.resolve(ctx.close()).catch(()=>{});
  }
  function stop(reason="cancelled"){session.stop(reason);cleanup();}
  function attach(s){
    if(nodes.has(s.id))return;
    const work=new AudioWorkletNodeImpl(ctx,"msi-opi-pcm-window",{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1],processorOptions:{source:s.id,originFrame:0}});
    const source=ctx.createMediaStreamSource(new MediaStreamImpl([s.track]));
    const lane={source,work};
    nodes.set(s.id,lane);
    work.port.onmessage=({data})=>{
      if(closed||nodes.get(s.id)!==lane)return;
      if(data?.type==="error"){stop("identity-lost");return;}
      if(data?.type!=="window")return;
      if(!refresh()||nodes.get(s.id)!==lane)return;
      const sequence=seq.get(s.id)+1;seq.set(s.id,sequence);
      void session.enqueue({...binding,source:s.id,sequence,startMs:data.startMs,endMs:data.endMs,wav:data.wav});
    };
    try{source.connect(work);work.connect(ctx.destination);}catch(e){detach(s.id);throw e;}
    // The registered processor writes zeros to every output, and the original track is never changed.
  }
  function refresh(){
    if(closed)return false;
    let p;try{p=read();}catch{p=null;}
    if(!p||!session.check()){stop("identity-lost");return false;}
    if(!started)return true;
    try{
      for(const s of input){if(s.kind==="microphone"&&p.microphoneAllowed!==true)detach(s.id);else attach(s);}
      return true;
    }catch{stop("capture-permission");return false;}
  }
  try{
    for(const s of input)s.track.addEventListener("ended",trackEnded);
    unsub=subscribePolicy(refresh);if(typeof unsub!=="function")throw Error("policy subscription required");
    if(closed)throw Error("capture revoked");
    ctx=new AudioContextImpl({sampleRate:16000,latencyHint:"interactive"});
    if(ctx.sampleRate!==16000)throw Error("16 kHz unavailable");
    await ctx.resume();if(!refresh())throw Error("capture revoked");
    await ctx.audioWorklet.addModule(workletUrl);if(!refresh())throw Error("capture revoked");
    started=true;if(!refresh())throw Error("capture revoked");
    watch=setInterval(refresh,250);
    return Object.freeze({stop,assignRole:session.assignRole,snapshot:session.snapshot,waitForIdle:session.waitForIdle,clear:()=>{session.clear();cleanup();}});
  }catch{stop("capture-permission");throw Error("capture-permission");}
}
