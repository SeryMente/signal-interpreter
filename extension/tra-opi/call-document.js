// Read-only OPI adapter: isolated call document, no capture or provider transfer.
(function(root){
  "use strict";
  if(!globalThis.chrome?.runtime||!root.SignalOpiSource)return;
  const api=root.SignalOpiSource;
  function currentCallId(){
    if(globalThis.window!==globalThis.window.top||location.origin!=="https://app.cloudinterpreter.com")return null;
    const m=/^\/call\/([A-Za-z0-9._~-]{1,160})\/?$/.exec(location.pathname);
    return m?m[1]:null;
  }
  const deny=reasonCode=>({ok:false,reasonCode,captureAuthorized:false,rolesVerified:false});
  async function requestOpiSource(type){
    const id=currentCallId();
    if(!id)return deny("source-route");
    try{
      const r=await chrome.runtime.sendMessage({type});
      if(currentCallId()!==id)return deny("identity-lost");
      if(!r?.ok)return deny(r?.reasonCode||"source-unavailable");
      const c=type==="SIGNAL_OPI_SOURCE_PROBE"?r.context:r;
      if(c?.callId!==id||!c.documentId||!Number.isSafeInteger(c.tabId))return deny("identity-lost");
      return r;
    }catch{return deny("source-unavailable");}
  }
  async function resolveSources(){
    const before=await requestOpiSource("SIGNAL_OPI_SOURCE_PROBE");
    if(!before.ok)return before;
    const resolved=api.resolveDocumentTracks(document,before.topology);
    if(!resolved.ok)return resolved;
    const fresh=await requestOpiSource("SIGNAL_OPI_SOURCE_CONTEXT");
    if(!api.same(before.context,fresh))return deny("identity-lost");
    const checked=api.resolveDocumentTracks(document,before.topology);
    if(!checked.ok||checked.sources.length!==resolved.sources.length||checked.sources.some((s,i)=>s.track!==resolved.sources[i]?.track))return deny("source-track-changed");
    return {ok:true,context:fresh,sources:checked.sources,captureAuthorized:false,rolesVerified:false};
  }
  // No autonomous probe, audio capture, session creation, or UI activation.
  root.SignalOpiCallDocument=Object.freeze({readContext:()=>requestOpiSource("SIGNAL_OPI_SOURCE_CONTEXT"),probe:()=>requestOpiSource("SIGNAL_OPI_SOURCE_PROBE"),resolveSources});
})(globalThis);
