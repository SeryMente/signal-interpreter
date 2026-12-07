// MSI isolated OPI candidate. No capture, storage, provider credential or network side effects.
import "./protocol.js";
export const {PROFILE,ROLE,validateWav}=globalThis.SignalOpiProtocol;
const remoteRole = r => r===ROLE.client||r===ROLE.lep;
const fail = code => Object.assign(new Error(code),{code});
const codeOf = e => ["timeout","cancelled","provider-response","provider-rate-limit","provider-unavailable","provider-rejected","capture-permission","identity-lost","invalid-window","speaker-attribution","backlog","sequence-gap","transport-error"].includes(e?.code)?e.code:"transport-error";
const integer = Number.isSafeInteger;
const validId = v => typeof v==="string"&&v.length>0&&v.length<=160;
function abortableDelay(ms,signal){
  if(signal.aborted)return Promise.reject(fail("cancelled"));
  return new Promise((resolve,reject)=>{
    const onAbort=()=>{clearTimeout(timer);reject(fail("cancelled"));};
    const timer=setTimeout(()=>{signal.removeEventListener("abort",onAbort);resolve();},ms);
    signal.addEventListener("abort",onAbort,{once:true});
  });
}
function checkSource(s){
  if(!s||!validId(s.id)||!["microphone","remote"].includes(s.kind))throw fail("capture-permission");
  if(s.kind==="microphone"&&s.role!==ROLE.interpreter)throw fail("capture-permission");
  if(s.kind==="remote"&&s.role!=null&&(!remoteRole(s.role)||s.verified!==true))throw fail("capture-permission");
}
function timelineSort(a,b){return a.startMs-b.startMs||a.endMs-b.endMs||a.source.localeCompare(b.source)||a.sequence-b.sequence||a.index-b.index;}
function speakerCompatible(a,b){
  if(a.role!==b.role)return false;
  if(a.speakerId||b.speakerId)return a.speakerId===b.speakerId;
  return a.role!==ROLE.unknown; // Unknown mixed remote voices: don't remove repeated legitimate speech.
}
function overlaps(a,b){return Math.min(a.endMs,b.endMs)-Math.max(a.startMs,b.startMs);}
function sameWindowEvidence(a,b){
  return a.source===b.source&&Math.abs(a.sequence-b.sequence)===1&&speakerCompatible(a,b)&&a.text===b.text&&overlaps(a,b)>0&&overlaps(a,b)>=0.7*Math.min(a.endMs-a.startMs,b.endMs-b.startMs);
}
// Raw recognition remains immutable. Only the display projection deduplicates exact matching
// evidence in adjacent windows. Ambiguous or dissimilar overlap is kept, never silently erased.
export function projectDialogue(raw){
  const result=[],bySource=new Map();
  for(const row of [...raw].sort(timelineSort)){
    // Only adjacent windows of the same source can contain duplicate evidence.
    // Retain findLast's insertion-order semantics without scanning prior unrelated turns.
    let buckets=bySource.get(row.source);
    if(!buckets){buckets=new Map();bySource.set(row.source,buckets);}
    const left=buckets.get(row.sequence-1)?.findLast(x=>sameWindowEvidence(x.row,row));
    const right=buckets.get(row.sequence+1)?.findLast(x=>sameWindowEvidence(x.row,row));
    const duplicate=(!left?right:!right?left:left.order>right.order?left:right)?.row;
    if(duplicate){duplicate.startMs=Math.min(duplicate.startMs,row.startMs);duplicate.endMs=Math.max(duplicate.endMs,row.endMs);duplicate.ids.push(row.id);}
    else{
      const projected={...row,ids:[row.id],overlap:false},item={row:projected,order:result.length};
      let bucket=buckets.get(row.sequence);if(!bucket){bucket=[];buckets.set(row.sequence,bucket);}
      bucket.push(item);result.push(projected);
    }
  }
  result.sort(timelineSort);
  for(let i=0;i<result.length;i++)for(let j=i+1;j<result.length&&result[j].startMs<result[i].endMs;j++)if(result[i].source!==result[j].source||result[i].speakerId&&result[j].speakerId&&result[i].speakerId!==result[j].speakerId){result[i].overlap=true;result[j].overlap=true;}
  return result;
}
export function createOpiSession({binding, sources, getPolicy, send, onChange=()=>{}, delay=abortableDelay, timeoutMs=25000}){
  if(!binding||!validId(binding.callId)||!validId(binding.sessionId)||!integer(binding.tabId)||binding.tabId<0||binding.explicitStart!==true||typeof getPolicy!=="function"||typeof send!=="function")throw fail("capture-permission");
  if(!Array.isArray(sources)||sources.length<2||sources.length>3||sources.filter(x=>x?.kind==="microphone").length!==1)throw fail("capture-permission");
  sources.forEach(checkSource);
  if(new Set(sources.map(x=>x.id)).size!==sources.length)throw fail("capture-permission");
  binding=Object.freeze({...binding});
  const lanes=new Map(sources.map(s=>[s.id,{source:Object.freeze({...s}),last:0,originMs:null,lastEnd:null,pending:0,queue:Promise.resolve(),paused:false,epoch:0,abort:new AbortController()}]));
  const controller=new AbortController(), rows=new Map(), assignments=new Map(), gaps=[];
  let state="active",stopReason=null,dirty=false,erased=false,projection=null;
  function projectedRows(){
    if(projection===null)projection=projectDialogue([...rows.values()].map(r=>({...r,role:assignments.get(r.id)||assignments.get(r.source+":"+r.speakerId)||r.role})));
    // A notification about queue state must not recompute the entire dialogue.
    // Return detached snapshots so external UI mutation cannot change the cache.
    return projection.map(r=>({...r,ids:r.ids.slice()}));
  }
  const snapshot=()=>({state,stopReason,rows:projectedRows(),gaps:gaps.map(g=>({...g})),pending:[...lanes.values()].reduce((n,l)=>n+l.pending,0),microphonePaused:[...lanes.values()].some(l=>l.source.kind==="microphone"&&l.paused)});
  function notify(){if(dirty)return;dirty=true;queueMicrotask(()=>{dirty=false;try{onChange(snapshot());}catch{/* UI observer cannot interrupt capture or cause retry. */}});}
  function gap(w,code){if(erased)return;gaps.push({source:w.source,sequence:w.sequence,startMs:w.startMs,endMs:w.endMs,code});notify();}
  function stop(reason="cancelled"){if(state==="stopped")return;state="stopped";stopReason=reason;controller.abort();for(const l of lanes.values())l.abort.abort();notify();}
  function syncMic(allowed){
    for(const l of lanes.values())if(l.source.kind==="microphone"&&l.paused===allowed){
      l.paused=!allowed;l.epoch++;l.abort.abort();l.abort=new AbortController();l.originMs=null;l.lastEnd=null;notify();
    }
  }
  function checkPolicy(lane){
    let p;try{p=getPolicy();}catch{stop("identity-lost");throw fail("identity-lost");}
    if(state!=="active"||controller.signal.aborted)throw fail("cancelled");
    if(!p||p.sessionId!==binding.sessionId||p.callId!==binding.callId||p.tabId!==binding.tabId||p.callActive!==true||p.captureAuthorized!==true||p.providerAuthorized!==true){stop("identity-lost");throw fail("identity-lost");}
    syncMic(p.microphoneAllowed===true);
    if(lane.source.kind==="microphone"&&lane.paused)throw fail("capture-permission");
    return p;
  }
  for(const lane of lanes.values())if(lane.source.kind==="remote")checkPolicy(lane);
  function validateWindow(w,lane){
    if(!w||w.sessionId!==binding.sessionId||w.callId!==binding.callId||w.tabId!==binding.tabId||w.source!==lane.source.id||!integer(w.sequence)||w.sequence<1||!integer(w.startMs)||!integer(w.endMs)||w.startMs<0||w.endMs<=w.startMs||w.endMs-w.startMs>PROFILE.windowMs)throw fail("invalid-window");
    validateWav(w.wav);
    if(lane.originMs!==null&&w.startMs!==lane.originMs+(w.sequence-1)*PROFILE.hopMs)throw fail("invalid-window");
    if(lane.lastEnd!==null&&w.startMs<lane.lastEnd-PROFILE.windowMs+PROFILE.hopMs)throw fail("invalid-window");
  }
  function normalizeResult(data,w,lane){
    if(!data||data.sessionId!==binding.sessionId||data.source!==w.source||data.sequence!==w.sequence||data.model!==PROFILE.model||!Array.isArray(data.segments))throw fail("provider-response");
    const out=[];
    for(let i=0;i<data.segments.length;i++){
      const s=data.segments[i];
      if(typeof s?.text!=="string"||!Number.isFinite(s.startMs)||!Number.isFinite(s.endMs)||s.startMs<w.startMs||s.endMs<=s.startMs||s.endMs>w.endMs)throw fail("provider-response");
      const t=s.text.trim();if(!t)continue;
      const verifiedSpeaker=lane.source.kind==="remote"&&s.speakerVerified===true&&validId(s.speakerId);
      const role=lane.source.role||(verifiedSpeaker&&remoteRole(s.role)?s.role:ROLE.unknown);
      out.push(Object.freeze({id:w.source+":"+w.sequence+":"+i,source:w.source,sequence:w.sequence,index:i,startMs:s.startMs,endMs:s.endMs,text:t,role,speakerId:verifiedSpeaker?s.speakerId:null,language:typeof s.language==="string"?s.language:"unknown"}));
    }
    return out;
  }
  async function oneAttempt(w,lane,epoch){
    checkPolicy(lane);
    if(lane.epoch!==epoch||lane.paused)throw fail("capture-permission");
    const laneSignal=lane.abort.signal;
    const child=new AbortController();
    const cancel=()=>child.abort();
    controller.signal.addEventListener("abort",cancel,{once:true});
    laneSignal.addEventListener("abort",cancel,{once:true});
    let timer, rejectAbort;
    const interrupted=new Promise((_,reject)=>{rejectAbort=()=>reject(fail(controller.signal.aborted?"cancelled":laneSignal.aborted?"capture-permission":"timeout"));child.signal.addEventListener("abort",rejectAbort,{once:true});});
    try{
      timer=setTimeout(()=>child.abort(),timeoutMs);
      const data=await Promise.race([Promise.resolve().then(()=>{if(child.signal.aborted||lane.epoch!==epoch)throw fail("cancelled");return send(w,{signal:child.signal,profile:PROFILE});}),interrupted]);
      checkPolicy(lane);
      if(lane.epoch!==epoch||child.signal.aborted)throw fail("capture-permission");
      return normalizeResult(data,w,lane);
    }finally{clearTimeout(timer);controller.signal.removeEventListener("abort",cancel);laneSignal.removeEventListener("abort",cancel);child.signal.removeEventListener("abort",rejectAbort);}
  }
  async function run(w,lane,epoch){
    for(let attempt=0;attempt<=PROFILE.retries;attempt++){
      try{
        const result=await oneAttempt(w,lane,epoch);
        // Revalidate at commit, not just after network: policy can change in the intervening microtask.
        checkPolicy(lane);
        if(erased||lane.epoch!==epoch||lane.paused)throw fail("capture-permission");
        for(const row of result)rows.set(row.id,row);
        if(result.length)projection=null;
        notify();return {ok:true};
      }
      catch(e){
        const code=codeOf(e);
        const retryable=["timeout","provider-rate-limit","provider-unavailable","transport-error"].includes(code);
        if(!retryable||attempt===PROFILE.retries||controller.signal.aborted||lane.epoch!==epoch){gap(w,code);return {ok:false,code};}
        try{const wait=code==="provider-rate-limit"?Math.max(100,Math.min(5000,Number(e.retryAfterMs)||500)):200*2**attempt;await delay(wait,lane.abort.signal);}
        catch{gap(w,"cancelled");return {ok:false,code:"cancelled"};}
      }
    }
  }
  function enqueue(w){
    const lane=lanes.get(w?.source);
    if(!lane||state!=="active")return Promise.resolve({ok:false,code:"capture-permission"});
    try{checkPolicy(lane);validateWindow(w,lane);}catch(e){const code=codeOf(e);if(w&&w.source===lane.source.id&&integer(w.sequence))gap(w,code);return Promise.resolve({ok:false,code});}
    if(w.sequence<=lane.last)return Promise.resolve({ok:false,code:"invalid-window"});
    if(w.sequence!==lane.last+1){gap(w,"sequence-gap");stop("sequence-gap");return Promise.resolve({ok:false,code:"sequence-gap"});}
    lane.last=w.sequence;if(lane.originMs===null)lane.originMs=w.startMs-(w.sequence-1)*PROFILE.hopMs;lane.lastEnd=w.endMs;
    if(lane.pending>=PROFILE.maxPending){gap(w,"backlog");return Promise.resolve({ok:false,code:"backlog"});}
    lane.pending++;
    // Copy audio to avoid a caller mutating a queued request.
    const packet=Object.freeze({...w,wav:w.wav.slice(0)});
    const epoch=lane.epoch;
    const work=lane.queue.then(()=>run(packet,lane,epoch)).finally(()=>{new Uint8Array(packet.wav).fill(0);lane.pending--;notify();});
    lane.queue=work.catch(()=>{});notify();return work;
  }
  // Manual confirmation changes role only, not the audio or recognized words. A verified
  // session-only speaker ID permits confirmation for that speaker across windows.
  function assignRole(id,role){
    const row=rows.get(id);
    if(!row||!remoteRole(role)||lanes.get(row.source).source.kind!=="remote"||lanes.get(row.source).source.role)return false;
    assignments.set(row.speakerId?row.source+":"+row.speakerId:id,role);projection=null;notify();return true;
  }
  function check(){if(state!=="active")return false;for(const l of lanes.values())if(l.source.kind==="remote")try{checkPolicy(l);}catch{return false;}return true;}
  function reportTail(source,startMs,endMs){if(!lanes.has(source)||!integer(startMs)||!integer(endMs)||startMs<0||endMs<=startMs)return false;gap({source,sequence:null,startMs,endMs},"tail-not-transcribed");return true;}
  function clear(){erased=true;stop("cancelled");rows.clear();assignments.clear();gaps.length=0;projection=null;notify();}
  return Object.freeze({enqueue,assignRole,check,stop,clear,reportTail,snapshot,waitForIdle:()=>Promise.all([...lanes.values()].map(l=>l.queue))});
}
