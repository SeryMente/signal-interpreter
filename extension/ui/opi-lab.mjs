// Synthetic-only extension laboratory. No capture of platform audio, microphone or Groq requests.
import {startOpiCapture} from "../tra-opi/capture.mjs";
import {PROFILE, ROLE, validateWav} from "../tra-opi/engine.mjs";
const start=document.getElementById("opiStart"),clear=document.getElementById("opiClear"),status=document.getElementById("opiStatus"),nativeStart=document.getElementById("start");
let active=null;
const rt=()=>globalThis.__SIGNAL_CAPTION_OVERLAY_RUNTIME__;
const say=value=>{status.textContent=value;};
async function guard(){
 const [state,tabs,native]=await Promise.all([chrome.storage.local.get("effectifState"),chrome.tabs.query({}),chrome.runtime.sendMessage({type:"SIGNAL_LAB_CONTEXT"})]);
 return !state.effectifState?.callId&&!tabs.some(t=>/^https:\/\/app\.cloudinterpreter\.com(?:\/|$)/i.test(t.url||""))&&native?.ok===true&&native.active!==true;
}
async function run(){
 if(active)return;
 rt()?.setOpiLab?.(null);status.dataset.result="";status.dataset.stage="guard";start.disabled=true;nativeStart.disabled=true;clear.disabled=true;
 let ctx=null,cap=null,timer=null,allowed=true,unsub=null;
 const tracks=[],oscillators=[];
 const revoke=()=>{allowed=false;cap?.stop("identity-lost");};
 const clearSession=()=>{revoke();cap?.clear();rt()?.setOpiLab?.(null);};
 active={clear:clearSession};
 const tabsChanged=()=>{void guard().then(ok=>{if(!ok)revoke();}).catch(revoke);};
 chrome.tabs.onUpdated.addListener(tabsChanged);chrome.tabs.onCreated.addListener(tabsChanged);chrome.storage.onChanged.addListener(tabsChanged);
 try{
   if(!await guard())throw Error("isolated-lab-required");
   status.dataset.stage="generator-context";ctx=new AudioContext({sampleRate:16000,sinkId:{type:"none"}});let resumeDeadline;try{await Promise.race([ctx.resume(),new Promise((_,reject)=>{resumeDeadline=setTimeout(()=>reject(Error("generator-startup-timeout")),5000);})]);}finally{clearTimeout(resumeDeadline);}
   status.dataset.stage="tab-identity";const tab=await chrome.tabs.getCurrent();if(!Number.isInteger(tab?.id))throw Error("lab-tab-required");
   const binding={sessionId:crypto.randomUUID(),callId:"synthetic-opi",tabId:tab.id,explicitStart:true};
   const descriptions=[{id:"client",kind:"remote",role:ROLE.client,verified:true,hz:330},{id:"lep",kind:"remote",role:ROLE.lep,verified:true,hz:440},{id:"mic",kind:"microphone",role:ROLE.interpreter,hz:550}];
   status.dataset.stage="synthetic-tracks";const sources=descriptions.map(s=>{const o=ctx.createOscillator(),out=ctx.createMediaStreamDestination();o.frequency.value=s.hz;o.connect(out);o.start();oscillators.push(o);const track=out.stream.getAudioTracks()[0];tracks.push(track);return {...s,track};});
   const texts={client:"No, 5 mg.",lep:"Yes, 5 mg.",mic:"No, cinco miligramos."};
   const policy=()=>allowed?{...binding,callActive:true,captureAuthorized:true,providerAuthorized:true,microphoneAllowed:true,trackIds:Object.fromEntries(sources.map(s=>[s.id,s.track.id])),participantRoles:{client:ROLE.client,lep:ROLE.lep}}:null;
   // All authorizations and responses are fixtures, restricted to this test page.
   const send=async(w,{signal})=>{if(!allowed||signal.aborted)throw Error("cancelled");validateWav(w.wav);return {sessionId:w.sessionId,source:w.source,sequence:w.sequence,model:PROFILE.model,segments:w.sequence===1?[{startMs:w.startMs,endMs:Math.min(w.endMs,w.startMs+500),text:texts[w.source],language:w.source==="mic"?"es":"en"}]:[]};};
   status.dataset.stage="capture-start";cap=await startOpiCapture({binding,sources,getPolicy:policy,subscribePolicy:fn=>{unsub=fn;return()=>{unsub=null;};},send,workletUrl:chrome.runtime.getURL("extension/tra-opi/pcm-worklet.js"),onChange:s=>{rt()?.setOpiLab?.(s,cap?.assignRole);}});
   status.dataset.stage="capture-running";say("Prueba sintética activa. Tres pistas generadas localmente; no se envía audio.");
   await new Promise(resolve=>{timer=setTimeout(resolve,7200);});
   if(!allowed)throw Error("isolated-lab-required");
   status.dataset.stage="capture-finish";const result=await cap.finish();rt()?.setOpiLab?.(result,cap.assignRole);
   const expected=[ROLE.client,ROLE.lep,ROLE.interpreter],roles=new Set(result.rows.map(x=>x.role));
   const pass=expected.every(x=>roles.has(x))&&result.rows.length===3&&result.gaps.length===0;
   say(pass?"PASS · tres roles y ruta PCM de laboratorio. Whisper simulado; no certifica llamadas.":"FAIL · prueba de integración sintética incompleta.");
   status.dataset.stage=pass?"complete":"result-incomplete";status.dataset.result=pass?"pass":"fail";
 }catch(error){
   if(["track-listeners","policy-subscription","audio-context","audio-resume","worklet-module","attach-tracks"].includes(error?.stage))status.dataset.stage=error.stage;
   cap?.stop("capture-permission");status.dataset.result="fail";say("Prueba detenida o no autorizada. Cierra la plataforma y termina cualquier prueba nativa.");
 }finally{
   allowed=false;unsub?.();clearTimeout(timer);for(const o of oscillators)try{o.stop();o.disconnect();}catch{}for(const t of tracks)try{t.stop();}catch{}if(ctx)try{await ctx.close();}catch{}
   chrome.tabs.onUpdated.removeListener(tabsChanged);chrome.tabs.onCreated.removeListener(tabsChanged);chrome.storage.onChanged.removeListener(tabsChanged);
   active=null;start.disabled=false;nativeStart.disabled=false;clear.disabled=false;
 }
}
start.addEventListener("click",()=>void run());
clear.addEventListener("click",()=>{active?.clear();rt()?.setOpiLab?.(null);clear.disabled=true;status.dataset.result="";say("Prueba OPI limpia. No hay audio ni texto guardado.");});
window.addEventListener("pagehide",()=>active?.clear(),{once:true});
