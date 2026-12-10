// Shared wire contract for the extension worker, isolated content modules, and server.
// No credential, endpoint, grant, logging, or network I/O on load.
(function(root){
"use strict";
const PROFILE = Object.freeze({model:"whisper-large-v3",sampleRate:16000,frames:104000,hop:96000,windowMs:6500,hopMs:6000,maxPending:3,retries:2});
const ROLE = Object.freeze({interpreter:"INTÉRPRETE",client:"CLIENTE",lep:"LEP",unknown:"POR IDENTIFICAR"});
const fail=code=>Object.assign(new Error(code),{code});
const WAV_BYTES=44+PROFILE.frames*2;
const MAX_GRANT_LIFETIME_MS=900000;
function windowMetadata(w){
  const id=x=>typeof x==="string"&&x.length>0&&x.length<=160;
  const int=Number.isSafeInteger;
  if(!w||!id(w.sessionId)||!id(w.callId)||!id(w.source)||!int(w.tabId)||w.tabId<0||!int(w.sequence)||w.sequence<1||!int(w.startMs)||!int(w.endMs)||w.startMs<0||w.endMs<=w.startMs||w.endMs-w.startMs>PROFILE.windowMs)throw fail("invalid-window");
  const {sessionId,callId,tabId,source,sequence,startMs,endMs}=w;
  return {sessionId,callId,tabId,source,sequence,startMs,endMs};
}
function sessionTokenValid(token){return typeof token==="string"&&token.length>=16&&token.length<=2048&&/^[A-Za-z0-9._~-]+$/.test(token);}
// Response bytes are bounded and owned buffers are wiped, including on abort.
function cancelBody(body){try{if(body&&!body.locked)void body.cancel().catch(()=>{});}catch{}}
async function readBounded(body,max,signal){
  if(!body||typeof body.getReader!=="function"||!Number.isSafeInteger(max)||max<1)throw fail("provider-response");
  if(signal?.aborted){cancelBody(body);throw fail("cancelled");}
  const reader=body.getReader(),out=new Uint8Array(max);let size=0,success=false;
  const cancel=()=>{try{void reader.cancel().catch(()=>{});}catch{}};
  signal?.addEventListener("abort",cancel,{once:true});
  try{
    if(signal?.aborted)throw fail("cancelled");
    for(;;){
      const {done,value}=await reader.read();
      if(done){if(signal?.aborted)throw fail("cancelled");break;}
      if(!(value instanceof Uint8Array))throw fail("provider-response");
      try{
        if(signal?.aborted)throw fail("cancelled");
        if(value.byteLength>max-size)throw fail("provider-response");
        out.set(value,size);size+=value.byteLength;
      }finally{value.fill(0);}
    }
    success=true;return out.subarray(0,size);
  }finally{
    signal?.removeEventListener("abort",cancel);
    if(!success){out.fill(0);cancel();}
    reader.releaseLock();
  }
}
async function readJsonBounded(body,max,signal){
  const bytes=await readBounded(body,max,signal);
  try{return JSON.parse(new TextDecoder().decode(bytes));}finally{bytes.fill(0);}
}
function createRelayClient({endpoint,getSessionToken,fetchImpl=globalThis.fetch,checkUpload=()=>{},admissionProof}){
  const url=new URL(endpoint);
  if(url.protocol!=="https:"||url.username||url.password||url.hash||url.search||typeof getSessionToken!=="function"||typeof fetchImpl!=="function"||typeof checkUpload!=="function")throw fail("capture-permission");
  if(admissionProof!==undefined&&(typeof admissionProof!=="string"||!/^[0-9a-f]{64}$/.test(admissionProof)))throw fail("capture-permission");
  const proofHeaders=admissionProof===undefined?{}:{"X-MSI-OPI-Admission":admissionProof};
  return async(w,{signal}={})=>{
    const meta=windowMetadata(w);validateWav(w.wav);
    if(signal?.aborted)throw fail("cancelled");
    let token;try{token=await getSessionToken(Object.freeze({...meta}));}catch{throw fail("capture-permission");}
    if(!sessionTokenValid(token))throw fail("capture-permission");
    if(signal?.aborted)throw fail("cancelled");
    // Fresh server attestation for this exact window BEFORE audio leaves the
    // browser. A session-start authorization is not sufficient.
    let preflight;
    try{preflight=await fetchImpl(url.href,{method:"POST",headers:{"Authorization":"Bearer "+token,"Content-Type":"application/json",...proofHeaders},body:JSON.stringify({schema:"msi-opi-window-preflight/v1",binding:meta}),signal,cache:"no-store",credentials:"omit",redirect:"error",referrerPolicy:"no-referrer"});}
    catch{throw fail(signal?.aborted?"cancelled":"provider-unavailable");}
    if(signal?.aborted){cancelBody(preflight.body);throw fail("cancelled");}
    if(!preflight.ok){cancelBody(preflight.body);throw fail(preflight.status===401||preflight.status===403?"capture-permission":preflight.status>=500?"provider-unavailable":"provider-rejected");}
    let permit;try{
      permit=await readJsonBounded(preflight.body,4096,signal);
      if(permit?.schema!=="msi-opi-window-permit/v1"||JSON.stringify(windowMetadata(permit.binding))!==JSON.stringify(meta)||!Number.isFinite(permit.expiresAt))throw Error("permit");
    }catch{throw fail(signal?.aborted?"cancelled":"provider-response");}
    if(signal?.aborted)throw fail("cancelled");
    if(permit.expiresAt<=Date.now())throw fail("capture-permission");
    try{await checkUpload(meta,{signal});}catch(e){
      const error=fail(signal?.aborted?"cancelled":e?.code==="identity-lost"?"identity-lost":"capture-permission");
      // Only the local check may report a MIC pause. A denial from the relay
      // remains a session-wide authority failure.
      if(error.code==="capture-permission"&&e?.localMicrophonePaused===true)error.localMicrophonePaused=true;
      throw error;
    }
    if(signal?.aborted)throw fail("cancelled");
    if(permit.expiresAt<=Date.now())throw fail("capture-permission");
    let response;
    try{response=await fetchImpl(url.href,{method:"POST",headers:{"Authorization":"Bearer "+token,"Content-Type":"application/octet-stream","X-MSI-OPI":JSON.stringify(meta),...proofHeaders},body:w.wav,signal,cache:"no-store",credentials:"omit",redirect:"error",referrerPolicy:"no-referrer"});}
    catch{throw fail(signal?.aborted?"cancelled":"provider-unavailable");}
    if(signal?.aborted){cancelBody(response.body);throw fail("cancelled");}
    if(!response.ok){
      cancelBody(response.body);
      if(response.status===429){const e=fail("provider-rate-limit");e.retryAfterMs=Math.max(100,Math.min(5000,(Number(response.headers.get("retry-after"))||.5)*1000));throw e;}
      throw fail(response.status===401||response.status===403?"capture-permission":response.status>=500?"provider-unavailable":"provider-rejected");
    }
    let data;try{data=await readJsonBounded(response.body,256*1024,signal);}catch{throw fail(signal?.aborted?"cancelled":"provider-response");}
    if(signal?.aborted)throw fail("cancelled");
    if(data?.callId!==meta.callId||data?.tabId!==meta.tabId||data?.sessionId!==meta.sessionId||data?.source!==meta.source||data?.sequence!==meta.sequence||data?.model!==PROFILE.model||!Array.isArray(data.segments))throw fail("provider-response");
    return data;
  };
}

function validateWav(wav){
  if(!(wav instanceof ArrayBuffer)||wav.byteLength!==44+PROFILE.frames*2)throw fail("invalid-window");
  const v=new DataView(wav),str=(o,n)=>String.fromCharCode(...new Uint8Array(wav,o,n));
  if(str(0,4)!=="RIFF"||v.getUint32(4,true)!==wav.byteLength-8||str(8,4)!=="WAVE"||str(12,4)!=="fmt "||v.getUint32(16,true)!==16||v.getUint16(20,true)!==1||v.getUint16(22,true)!==1||v.getUint32(24,true)!==16000||v.getUint32(28,true)!==32000||v.getUint16(32,true)!==2||v.getUint16(34,true)!==16||str(36,4)!=="data"||v.getUint32(40,true)!==PROFILE.frames*2)throw fail("invalid-window");
}
const permissionFields=["captureAuthorized","providerAuthorized","processingAuthorized","zeroDataRetention","quotaConfirmed"];
const safeId=x=>typeof x==="string"&&/^[A-Za-z0-9._~-]{1,160}$/.test(x);
function startMetadata(value){
  if(!value||!safeId(value.callId)||!safeId(value.documentId)||!Number.isSafeInteger(value.tabId)||value.tabId<0||
    typeof value.callStartedAt!=="string"||value.callStartedAt.length>64||!Number.isFinite(Date.parse(value.callStartedAt))||
    !Array.isArray(value.sources)||value.sources.length<2||value.sources.length>3)throw fail("capture-permission");
  const sources=value.sources.map((s,i)=>{
    const id=i===0?"mic":"remote-"+i,kind=i===0?"microphone":"remote";
    if(!s||s.id!==id||s.kind!==kind||!safeId(s.trackId))throw fail("capture-permission");
    return {id,kind,trackId:s.trackId};
  });
  if(new Set(sources.map(s=>s.trackId)).size!==sources.length)throw fail("capture-permission");
  const {callId,tabId,documentId,callStartedAt}=value;
  return {callId,tabId,documentId,callStartedAt,sources};
}
function sameStart(a,b){
  try{return JSON.stringify(startMetadata(a))===JSON.stringify(startMetadata(b));}catch{return false;}
}
function normalizeLease(lease,requested,now=Date.now()){
  const meta=startMetadata(requested);
  if(!lease||!sameStart(lease.binding,meta)||!safeId(lease.sessionId)||
    !permissionFields.every(k=>lease[k]===true)||!Number.isFinite(lease.expiresAt)||lease.expiresAt<=now||
    !Array.isArray(lease.sources)||lease.sources.length!==meta.sources.length)throw fail("capture-permission");
  const named=new Set();
  const sources=meta.sources.map((m,i)=>{
    const s=lease.sources[i];
    if(!s||s.id!==m.id||s.kind!==m.kind||s.trackId!==m.trackId||s.sourceVerified!==true)throw fail("capture-permission");
    if(i===0){
      if(s.role!==ROLE.interpreter||s.roleVerified!==true)throw fail("capture-permission");
    }else if(s.role!=null){
      if(![ROLE.client,ROLE.lep].includes(s.role)||s.roleVerified!==true||named.has(s.role))throw fail("capture-permission");
      // A single remote stream may contain both remote speakers: never label
      // the entire mixed or unclassified source with one participant.
      if(meta.sources.length!==3)throw fail("capture-permission");
      named.add(s.role);
    }else if(s.roleVerified===true)throw fail("capture-permission");
    return {...m,sourceVerified:true,role:s.role??null,roleVerified:s.roleVerified===true};
  });
  return {binding:meta,sessionId:lease.sessionId,expiresAt:lease.expiresAt,
    ...Object.fromEntries(permissionFields.map(k=>[k,true])),sources};
}
function sameLeaseAuthority(a,b){
  return a?.sessionId===b?.sessionId&&sameStart(a?.binding,b?.binding)&&JSON.stringify(a?.sources)===JSON.stringify(b?.sources);
}
function createRelayPreflight({endpoint,getSessionToken,fetchImpl=root.fetch,requireAdmissionProof=false}){
  let url;try{url=new URL(endpoint);}catch{throw fail("capture-permission");}
  if(url.protocol!=="https:"||url.username||url.password||url.search||url.hash||
    typeof getSessionToken!=="function"||typeof fetchImpl!=="function")throw fail("capture-permission");
  return async(request,{signal}={})=>{
    const meta=startMetadata(request);
    if(signal?.aborted)throw fail("cancelled");
    let token;try{token=await getSessionToken(meta);}catch{throw fail("capture-permission");}
    if(!sessionTokenValid(token)||signal?.aborted)throw fail("capture-permission");
    let response;
    try{response=await fetchImpl(url.href,{method:"POST",headers:{"Authorization":"Bearer "+token,"Content-Type":"application/json"},
      body:JSON.stringify({schema:"msi-opi-preflight/v1",binding:meta}),signal,cache:"no-store",credentials:"omit",redirect:"error",referrerPolicy:"no-referrer"});}
    catch{throw fail(signal?.aborted?"cancelled":"provider-unavailable");}
    if(signal?.aborted){cancelBody(response.body);throw fail("cancelled");}
    if(!response.ok){cancelBody(response.body);throw fail([401,403].includes(response.status)?"capture-permission":"provider-unavailable");}
    let lease;try{lease=await readJsonBounded(response.body,8192,signal);}catch{throw fail(signal?.aborted?"cancelled":"provider-response");}
    if(signal?.aborted)throw fail("cancelled");
    const now=Date.now(),normalized=normalizeLease(lease,meta,now);
    if(normalized.expiresAt-now>MAX_GRANT_LIFETIME_MS)throw fail("capture-permission");
    if(requireAdmissionProof){
      if(typeof lease.admissionProof!=="string"||!/^[0-9a-f]{64}$/.test(lease.admissionProof))throw fail("capture-permission");
      return {...normalized,admissionProof:lease.admissionProof};
    }
    return normalized;
  };
}
root.SignalOpiProtocol=Object.freeze({PROFILE,ROLE,WAV_BYTES,MAX_GRANT_LIFETIME_MS,validateWav,windowMetadata,sessionTokenValid,readBounded,startMetadata,
  normalizeLease,sameStart,sameLeaseAuthority,createRelayClient,createRelayPreflight});
})(globalThis);
