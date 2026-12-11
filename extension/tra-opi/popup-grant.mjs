// Candidate popup adapter for the existing trusted receiver, not a grant issuer.
// A token obtained via separately approved authority is supplied by an explicit
// local gesture. No clipboard access, storage write, auto-start or provider I/O.
import {sessionTokenValid} from "./relay-client.mjs";
const deny=reasonCode=>Object.freeze({ok:false,state:"UNAVAILABLE",reasonCode,captureVerified:false,providerVerified:false});
const trusted=e=>typeof Event==="function"&&e instanceof Event&&e.isTrusted===true;
const allowed=new Set(["provider-unconfigured","grant-missing","session-active","capture-permission","identity-lost","provider-unavailable"]);
const safeReason=x=>allowed.has(x)?x:"capture-permission";
function route(url){
 try{const u=new URL(url);if(u.origin!=="https://app.cloudinterpreter.com"||u.username||u.password)return null;
 return /^\/call\/([A-Za-z0-9._~-]{1,160})\/?$/.exec(u.pathname)?.[1]??null}catch{return null}
}
export function createPopupGrantInstaller({chromeApi=globalThis.chrome}={}){
 if(!chromeApi?.runtime?.sendMessage||!chromeApi?.tabs?.query||!chromeApi?.storage?.local?.get)throw Error("popup prerequisites");
 let busy=false,retired=false;
 async function target(){
   const tabs=await chromeApi.tabs.query({active:true,currentWindow:true});
   if(!Array.isArray(tabs)||tabs.length!==1)return null;
   const t=tabs[0],callId=route(t.url);
   if(!callId||!Number.isSafeInteger(t.id)||t.id<0||t.discarded===true||(t.pendingUrl&&route(t.pendingUrl)!==callId))return null;
   const values=await chromeApi.storage.local.get(["effectifState","signalLabLock"]),s=values?.effectifState;
   if(values?.signalLabLock===true||s?.callId!==callId||s.callSourceTabId!==t.id||s.pendingCallEnd||
      typeof s.callStartedAt!=="string"||!Number.isFinite(Date.parse(s.callStartedAt)))return null;
   return {tabId:t.id,callId,callStartedAt:s.callStartedAt}
 }
 const same=(a,b)=>!!a&&!!b&&a.tabId===b.tabId&&a.callId===b.callId&&a.callStartedAt===b.callStartedAt;
 async function install(event,input){
   if(!trusted(event)||retired||busy)return deny("capture-permission");
   if(!input||typeof input.value!=="string")return deny("capture-permission");
   // Clear the owned input immediately. JS strings and browser internals
   // cannot be guaranteed zeroized. Never persist or log the capability.
   let token=input.value.trim();input.value="";
   if(!sessionTokenValid(token))return deny("capture-permission");
   busy=true;
   try{
     const a=await target();if(retired||!a)return deny("identity-lost");
     const status=await chromeApi.runtime.sendMessage({type:"SIGNAL_OPI_PROVIDER_STATUS",tabId:a.tabId});
     if(retired)return deny("identity-lost");
     if(status?.ok!==true)return deny(safeReason(status?.reasonCode));
     if(status.configured!==true)return deny("provider-unconfigured");
     if(status.active!==false)return deny("session-active");
     if(!same(a,await target())||retired)return deny("identity-lost");
     const r=await chromeApi.runtime.sendMessage({type:"SIGNAL_OPI_INSTALL_GRANT",tabId:a.tabId,token});
     token="";
     if(retired||!same(a,await target()))return deny("identity-lost");
     if(r?.ok!==true)return deny(safeReason(r?.reasonCode));
     // The worker stored an opaque candidate only. Server preflight must still
     // verify the signed token, exact document/source and live authority.
     return Object.freeze({ok:true,state:"GRANT_STORED_PREFLIGHT_REQUIRED",reasonCode:null,captureVerified:false,providerVerified:false});
   }catch{return deny(retired?"identity-lost":"provider-unavailable")}
   finally{token="";busy=false}
 }
 return Object.freeze({install,dispose(){retired=true}});
}
