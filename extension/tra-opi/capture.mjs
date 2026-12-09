// Browser adapter. Wired only in the isolated synthetic lab until production attestation is available. Only consumes externally attested tracks.
// No getUserMedia, tabCapture, track.stop(), replaceTrack or modification of call audio.
import {createOpiSession} from "./engine.mjs";
import {createRelayClient,sessionTokenValid} from "./relay-client.mjs";
// The worklet transfers its derivative WAV to this document. Only that owned
// buffer is erased; the engine makes its own bounded queue copy synchronously.
function eraseWorkletWindow({data}){
  if(data?.type==="window"&&data.wav instanceof ArrayBuffer)try{new Uint8Array(data.wav).fill(0);}catch{}
}

export async function startOpiCapture({binding,sources,getPolicy,subscribePolicy,send,onChange,workletUrl,
  AudioContextImpl=globalThis.AudioContext,AudioWorkletNodeImpl=globalThis.AudioWorkletNode,MediaStreamImpl=globalThis.MediaStream,startupTimeoutMs=5000}){
  if(!Array.isArray(sources)||!binding?.explicitStart||typeof getPolicy!=="function"||typeof subscribePolicy!=="function"||!workletUrl)throw Error("capture-permission");
  const input=sources.map(s=>({...s})),nodes=new Map(),seq=new Map(input.map(s=>[s.id,0]));
  if(new Set(input.map(s=>s.track?.id)).size!==input.length)throw Error("capture-permission");
  const read=()=>{
    const p=getPolicy();
    if(!p||p.callId!==binding.callId||p.tabId!==binding.tabId||p.sessionId!==binding.sessionId||p.callActive!==true||p.captureAuthorized!==true||p.providerAuthorized!==true)return null;
    if(!input.every(s=>s.track?.kind==="audio"&&s.track.readyState==="live"&&typeof s.track.id==="string"&&p.trackIds?.[s.id]===s.track.id&&(s.kind!=="remote"||s.role==null||p.participantRoles?.[s.id]===s.role)))return null;
    return p;
  };
  if(!read())throw Error("capture-permission");
  binding=Object.freeze({...binding});
  const session=createOpiSession({binding,sources:input.map(({track,...s})=>s),getPolicy:read,send,onChange:s=>{if(s.state==="stopped")cleanup();onChange?.(s);}});
  let ctx=null,unsub=null,watch=null,closed=false,started=false,finishing=false,finishPromise=null,startStage="track-listeners",attachFailed=false,resumed=false;
  const trackEnded=()=>stop("identity-lost");
  const silentSink=()=>{try{return ctx?.sinkId?.type==="none";}catch{return false;}};
  const sinkChanged=()=>{if(!silentSink())stop("capture-permission");};
  const contextChanged=()=>{if(resumed&&ctx?.state!=="running")stop("capture-permission");};
  const startupDeadline=Math.max(1,Math.min(10000,Number(startupTimeoutMs)||5000));
  async function boundedStart(promise){
    let timer;
    try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("startup-timeout")),startupDeadline);})]);}
    finally{clearTimeout(timer);}
  }
  const clock=()=>Math.max(0,Math.round((ctx?.currentTime||0)*1000));
  function detach(id,recordTail=true){
    const lane=nodes.get(id);if(!lane)return;
    nodes.delete(id);lane.work.port.onmessage=eraseWorkletWindow;
    try{lane.work.removeEventListener?.("processorerror",lane.processorFailed);}catch{}
    if(recordTail&&!lane.flushed)session.reportTail(id,lane.lastEnd,Math.max(lane.lastEnd,lane.cutoff??clock()));
    lane.resolveFlush?.(false);
    try{lane.work.port.postMessage({type:"abort"});}catch{}
    try{lane.source.disconnect();}catch{}
    try{lane.work.disconnect();}catch{}
    try{lane.silent.disconnect();}catch{}
  }
  function cleanup(){
    if(closed)return;closed=true;
    if(watch!==null)clearInterval(watch);
    try{unsub?.();}catch{}
    for(const s of input){s.track.removeEventListener("ended",trackEnded);detach(s.id);}
    if(ctx){try{ctx.removeEventListener?.("sinkchange",sinkChanged);}catch{}try{ctx.removeEventListener?.("statechange",contextChanged);}catch{}try{Promise.resolve(ctx.close()).catch(()=>{});}catch{}}
  }
  function stop(reason="cancelled"){session.stop(reason);cleanup();}
  function attach(s){
    if(nodes.has(s.id))return;
    const work=new AudioWorkletNodeImpl(ctx,"msi-opi-pcm-window",{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1],processorOptions:{source:s.id,originFrame:0}});
    const source=ctx.createMediaStreamSource(new MediaStreamImpl([s.track]));
    const silent=ctx.createGain();silent.gain.value=0;
    const lane={source,work,silent,lastEnd:clock(),flushed:false,cutoff:null,resolveFlush:null,workSequence:0};
    nodes.set(s.id,lane);
    lane.processorFailed=()=>{if(!closed&&nodes.get(s.id)===lane)stop("capture-permission");};
    work.addEventListener?.("processorerror",lane.processorFailed);
    work.port.onmessage=event=>{
      const {data}=event;
      try{
        if(closed||nodes.get(s.id)!==lane)return;
        if(data?.type==="error"){stop(data.code==="backlog"?"backlog":"identity-lost");return;}
        if(data?.type==="flushed"){lane.flushed=true;lane.resolveFlush?.(true);return;}
        if(data?.type!=="window")return;
        if(!refresh()||nodes.get(s.id)!==lane)return;
        if(data.source!==s.id||data.sequence!==lane.workSequence+1){stop("identity-lost");return;}
        lane.workSequence=data.sequence;
        const sequence=seq.get(s.id)+1;seq.set(s.id,sequence);lane.lastEnd=Math.max(lane.lastEnd,Number(data.endMs)||0);
        const pending=session.enqueue({...binding,source:s.id,sequence,startMs:data.startMs,endMs:data.endMs,wav:data.wav});
        // Acknowledge ownership transfer, not provider completion. A stalled
        // document cannot accumulate worklet messages; a full engine queue
        // stops only the derivative session rather than burdening the call.
        work.port.postMessage({type:"ack",sequence:data.sequence});
        void pending.then(result=>{
          if(!closed&&["backlog","invalid-window","sequence-gap"].includes(result.code))stop(result.code);
        },()=>{if(!closed)stop("capture-permission");});
      }catch{stop("capture-permission");}
      finally{eraseWorkletWindow(event);}
    };
    try{source.connect(work);work.connect(silent);silent.connect(ctx.destination);}catch(e){detach(s.id);throw e;}
    // Independent zero-gain safety barrier; no change to the original call output.
  }
  function refresh(){
    if(closed)return false;
    if(ctx&&(!silentSink()||resumed&&ctx.state!=="running")){stop("capture-permission");return false;}
    let p;try{p=read();}catch{p=null;}
    if(!p||!session.check()){stop("identity-lost");return false;}
    if(!started)return true;
    try{
      for(const s of input){if(s.kind==="microphone"&&p.microphoneAllowed!==true)detach(s.id);else if(!finishing)attach(s);}
      return true;
    }catch{attachFailed=true;stop("capture-permission");return false;}
  }
  function finish(){
    if(finishPromise)return finishPromise;
    if(!refresh())return Promise.resolve(session.snapshot());
    finishing=true;
    finishPromise=(async()=>{
      let timer;
      const cutoff=clock();
      const flushes=[...nodes.entries()].map(([id,lane])=>{
        lane.cutoff=cutoff;
        try{lane.source.disconnect();}catch{}
        return new Promise(resolve=>{lane.resolveFlush=resolve;try{lane.work.port.postMessage({type:"flush"});}catch{resolve(false);}});
      });
      try{
        await Promise.race([Promise.all(flushes),new Promise(resolve=>{timer=setTimeout(resolve,750);})]);
        clearTimeout(timer);
        for(const id of [...nodes.keys()])detach(id);
        if(!closed&&refresh()){
          await Promise.race([session.waitForIdle(),new Promise(resolve=>{timer=setTimeout(resolve,30000);})]);
          clearTimeout(timer);
        }
      }finally{clearTimeout(timer);stop("operator-stop");}
      await session.waitForIdle();return session.snapshot();
    })();
    return finishPromise;
  }
  try{
    for(const s of input)s.track.addEventListener("ended",trackEnded);
    startStage="policy-subscription";unsub=subscribePolicy(refresh);if(typeof unsub!=="function")throw Error("policy subscription required");
    if(closed){try{unsub();}catch{}throw Error("capture revoked");}
    // Chrome >=116: an independent silent sink has a render clock even without a physical output device.
    // The zero-gain barrier remains in place and no call track or output is modified.
    startStage="audio-context";ctx=new AudioContextImpl({sampleRate:16000,latencyHint:"interactive",sinkId:{type:"none"}});
    // A constructor request is not proof: refuse a physical/default sink before attaching any track.
    if(!silentSink())throw Error("silent sink unavailable");
    ctx.addEventListener?.("sinkchange",sinkChanged);
    ctx.addEventListener?.("statechange",contextChanged);
    if(ctx.sampleRate!==16000)throw Error("16 kHz unavailable");
    startStage="worklet-module";await boundedStart(ctx.audioWorklet.addModule(workletUrl));if(!refresh())throw Error("capture revoked");
    startStage="attach-tracks";started=true;if(!refresh())throw Error("capture revoked");
    startStage="audio-resume";await boundedStart(ctx.resume());
    if(ctx.state!=="running")throw Error("audio context not running");
    resumed=true;if(!refresh())throw Error("capture revoked");
    watch=setInterval(refresh,250);
    return Object.freeze({stop,finish,assignRole:session.assignRole,snapshot:session.snapshot,waitForIdle:session.waitForIdle,clear:()=>{stop();session.clear();}});
  }catch{stop("capture-permission");throw Object.assign(Error("capture-permission"),{stage:attachFailed?"attach-tracks":startStage});}
}

// Integration boundary for an extension-controlled source and trusted server permit.
// No permission prompt, default endpoint, credential storage, platform hook or implied live activation.
// The caller must obtain actual track identities and an independently authenticated, revocable permit.
export async function startAuthorizedOpiCapture({binding,sources,getPolicy,subscribePolicy,endpoint,getSessionToken,fetchImpl,onChange,workletUrl,AudioContextImpl,AudioWorkletNodeImpl,MediaStreamImpl,startupTimeoutMs}){
  if(typeof getPolicy!=="function"||typeof subscribePolicy!=="function"||typeof getSessionToken!=="function")throw Error("capture-permission");
  let providerDenied=false;
  let url;try{url=new URL(endpoint).href;}catch{throw Error("capture-permission");}
  const read=()=>{
    let p;try{p=getPolicy();}catch{return null;}
    if(providerDenied||!p||p.sessionId!==binding?.sessionId||p.callId!==binding?.callId||p.tabId!==binding?.tabId||
      p.callActive!==true||p.captureAuthorized!==true||p.providerAuthorized!==true||
      p.processingAuthorized!==true||p.zeroDataRetention!==true||p.quotaConfirmed!==true||
      p.relayEndpoint!==url||!Number.isFinite(p.permitExpiresAt)||p.permitExpiresAt<=Date.now())return null;
    return p;
  };
  if(!read())throw Error("capture-permission");
  const relay=createRelayClient({endpoint:url,fetchImpl,checkUpload:()=>{if(!read())throw Error("capture-permission");},getSessionToken:async(meta)=>{
    const p=read();if(!p||meta.sessionId!==binding.sessionId||meta.callId!==binding.callId||meta.tabId!==binding.tabId)throw Error("capture-permission");
    const token=await getSessionToken(meta);
    if(!read()||!sessionTokenValid(token))throw Error("capture-permission");
    return token;
  }});
  const send=async(w,options)=>{
    if(!read())throw Object.assign(Error("capture-permission"),{code:"capture-permission"});
    try{return await relay(w,options);}
    catch(e){if(e?.code==="capture-permission")providerDenied=true;throw e;}
  };
  return startOpiCapture({binding,sources,getPolicy:read,subscribePolicy,send,onChange,workletUrl,AudioContextImpl,AudioWorkletNodeImpl,MediaStreamImpl,startupTimeoutMs});
}
