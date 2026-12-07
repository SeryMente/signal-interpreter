// Synthetic-only extension laboratory. No capture of platform audio, microphone or Groq requests.
import {startOpiCapture} from "../tra-opi/capture.mjs";
import {PROFILE, ROLE, validateWav} from "../tra-opi/engine.mjs";
const start=document.getElementById("opiStart"),clear=document.getElementById("opiClear"),status=document.getElementById("opiStatus"),nativeStart=document.getElementById("start");
let active=null;
const rt=()=>globalThis.__SIGNAL_CAPTION_OVERLAY_RUNTIME__;
const say=value=>{status.textContent=value;};
const platformUrl=u=>/^https:\/\/app\.cloudinterpreter\.com(?:\/|$)/i.test(u||"");
async function guard(){
 let deadline;
 try{
   const [state,tabs,native]=await Promise.race([
     Promise.all([chrome.storage.local.get("effectifState"),chrome.tabs.query({}),chrome.runtime.sendMessage({type:"SIGNAL_LAB_CONTEXT"})]),
     new Promise((_,reject)=>{deadline=setTimeout(()=>reject(Error("guard-timeout")),3000);})
   ]);
   if(state.effectifState?.callId)return {ok:false,reason:"real-call-active"};
   if(tabs.some(t=>platformUrl(t.url)||platformUrl(t.pendingUrl)))return {ok:false,reason:"platform-tab-present"};
   if(native?.ok!==true)return {ok:false,reason:"native-context-unavailable"};
   if(native.active!==true)return {ok:true};
   return {ok:false,reason:"native-lab-active"};
 }catch(error){return {ok:false,reason:error?.message==="guard-timeout"?"guard-timeout":"guard-api-error"};}
 finally{clearTimeout(deadline);}
}
async function run(){
 if(active)return;
 rt()?.setOpiLab?.(null);status.dataset.result="";status.dataset.stage="guard";status.dataset.reason="";start.disabled=true;nativeStart.disabled=true;clear.disabled=true;
 let ctx=null,cap=null,timer=null,allowed=true,publishProjection=true,policyListener=null,monitor=null,monitoring=true,checking=false,recheck=false;
 const tracks=[],oscillators=[];
 const revoke=(reason)=>{if(!allowed)return;allowed=false;status.dataset.reason=reason;policyListener?.();cap?.stop("identity-lost");};
 const clearSession=()=>{publishProjection=false;revoke("operator-clear");cap?.clear();rt()?.setOpiLab?.(null);};
 active={clear:clearSession};
 // Coalesce unrelated storage/telemetry updates. A positive call or platform-tab
 // event revokes immediately; uncertain state still fails closed on the bounded check.
 async function checkGuard(){
   if(!monitoring||!allowed)return;
   if(checking){recheck=true;return;}
   checking=true;
   try{do{recheck=false;const g=await guard();if(monitoring&&!g.ok)revoke(g.reason);}while(monitoring&&allowed&&recheck);}
   finally{checking=false;}
 }
 const tabUpdated=(_id,change,tab)=>{if(platformUrl(change.url)||platformUrl(tab?.url)||platformUrl(tab?.pendingUrl))revoke("platform-tab-present");else if(change.url||tab?.pendingUrl)void checkGuard();};
 const tabCreated=tab=>{if(platformUrl(tab?.url)||platformUrl(tab?.pendingUrl))revoke("platform-tab-present");else void checkGuard();};
 const storageChanged=(changes,area)=>{
   if(area==="local"&&changes.effectifState?.newValue?.callId){revoke("real-call-active");return;}
   if((area==="local"&&changes.effectifState?.oldValue?.callId!==changes.effectifState?.newValue?.callId)||(area==="session"&&changes.signalCaptionLab)||changes.signalLabLock)void checkGuard();
 };
 chrome.tabs.onUpdated.addListener(tabUpdated);chrome.tabs.onCreated.addListener(tabCreated);chrome.storage.onChanged.addListener(storageChanged);
 try{
   const initial=await guard();if(!initial.ok){revoke(initial.reason);throw Error("isolated-lab-required");}
   monitor=setInterval(()=>void checkGuard(),500);
   status.dataset.stage="generator-context";ctx=new AudioContext({sampleRate:16000,sinkId:{type:"none"}});let resumeDeadline;try{await Promise.race([ctx.resume(),new Promise((_,reject)=>{resumeDeadline=setTimeout(()=>reject(Error("generator-startup-timeout")),5000);})]);}finally{clearTimeout(resumeDeadline);}
   status.dataset.stage="tab-identity";const tab=await chrome.tabs.getCurrent();if(!Number.isInteger(tab?.id))throw Error("lab-tab-required");
   const binding={sessionId:crypto.randomUUID(),callId:"synthetic-opi",tabId:tab.id,explicitStart:true};
   const descriptions=[{id:"client",kind:"remote",role:ROLE.client,verified:true,hz:330},{id:"lep",kind:"remote",role:ROLE.lep,verified:true,hz:440},{id:"mic",kind:"microphone",role:ROLE.interpreter,hz:550}];
   status.dataset.stage="synthetic-tracks";const sources=descriptions.map(s=>{const o=ctx.createOscillator(),out=ctx.createMediaStreamDestination();o.frequency.value=s.hz;o.connect(out);o.start();oscillators.push(o);const track=out.stream.getAudioTracks()[0];tracks.push(track);return {...s,track};});
   const texts={client:"No, 5 mg.",lep:"Yes, 5 mg.",mic:"No, cinco miligramos."};
   const policy=()=>allowed?{...binding,callActive:true,captureAuthorized:true,providerAuthorized:true,microphoneAllowed:true,trackIds:Object.fromEntries(sources.map(s=>[s.id,s.track.id])),participantRoles:{client:ROLE.client,lep:ROLE.lep}}:null;
   // All authorizations and responses are fixtures, restricted to this test page.
   const send=async(w,{signal})=>{if(!allowed||signal.aborted)throw Error("cancelled");validateWav(w.wav);return {sessionId:w.sessionId,source:w.source,sequence:w.sequence,model:PROFILE.model,segments:w.sequence===1?[{startMs:w.startMs,endMs:Math.min(w.endMs,w.startMs+500),text:texts[w.source],language:w.source==="mic"?"es":"en"}]:[]};};
   status.dataset.stage="capture-start";cap=await startOpiCapture({binding,sources,getPolicy:policy,subscribePolicy:fn=>{policyListener=fn;return()=>{policyListener=null;};},send,workletUrl:chrome.runtime.getURL("extension/tra-opi/pcm-worklet.js"),onChange:s=>{if(publishProjection)rt()?.setOpiLab?.(s,cap?.assignRole);}});
   status.dataset.stage="capture-running";say("Prueba sintética activa. Tres pistas generadas localmente; no se envía audio.");
   await new Promise(resolve=>{timer=setTimeout(resolve,7200);});
   const finalGuard=await guard();if(!finalGuard.ok)revoke(finalGuard.reason);if(!allowed)throw Error("isolated-lab-required");
   status.dataset.stage="capture-finish";const result=await cap.finish();if(publishProjection)rt()?.setOpiLab?.(result,cap.assignRole);
   const expected=[ROLE.client,ROLE.lep,ROLE.interpreter],roles=new Set(result.rows.map(x=>x.role));
   const pass=expected.every(x=>roles.has(x))&&result.rows.length===3&&result.gaps.length===0;
   say(pass?"PASS · tres roles y ruta PCM de laboratorio. Whisper simulado; no certifica llamadas.":"FAIL · prueba de integración sintética incompleta.");
   status.dataset.stage=pass?"complete":"result-incomplete";if(!pass&&!status.dataset.reason)status.dataset.reason="rows-"+result.rows.length+"-gaps-"+result.gaps.length;status.dataset.result=pass?"pass":"fail";
 }catch(error){
   if(["track-listeners","policy-subscription","audio-context","audio-resume","worklet-module","attach-tracks"].includes(error?.stage))status.dataset.stage=error.stage;
   cap?.stop("capture-permission");status.dataset.result="fail";say("Prueba detenida o no autorizada. Cierra la plataforma y termina cualquier prueba nativa.");
 }finally{
   monitoring=false;allowed=false;clearInterval(monitor);policyListener=null;clearTimeout(timer);for(const o of oscillators)try{o.stop();o.disconnect();}catch{}for(const t of tracks)try{t.stop();}catch{}if(ctx)try{await ctx.close();}catch{}
   chrome.tabs.onUpdated.removeListener(tabUpdated);chrome.tabs.onCreated.removeListener(tabCreated);chrome.storage.onChanged.removeListener(storageChanged);
   active=null;start.disabled=false;nativeStart.disabled=false;clear.disabled=false;
 }
}
start.addEventListener("click",()=>void run());
clear.addEventListener("click",()=>{active?.clear();rt()?.setOpiLab?.(null);clear.disabled=true;status.dataset.result="";say("Prueba OPI limpia. No hay audio ni texto guardado.");});
window.addEventListener("pagehide",()=>active?.clear(),{once:true});
