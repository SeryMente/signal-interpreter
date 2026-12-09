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
  // No autonomous topology probe, capture or UI activation.
  root.SignalOpiCallDocument=Object.freeze({readContext:()=>requestOpiSource("SIGNAL_OPI_SOURCE_CONTEXT"),probe:()=>requestOpiSource("SIGNAL_OPI_SOURCE_PROBE"),resolveSources});
  // Reuse the existing extension-owned live TAB. Never inject a presentation
  // into the platform DOM or access the microphone by a new acquisition path.
  const VIEW_PORT="signal-opi-view/v1";
  const trustedView=sender=>sender?.id===chrome.runtime.id&&typeof chrome.runtime.getURL==="function"&&
    sender.url===chrome.runtime.getURL("extension/ui/live.html")&&(!sender.documentLifecycle||sender.documentLifecycle==="active");
  const matches=(expected,actual)=>actual?.ok===true&&expected?.callId===actual.callId&&expected.tabId===actual.tabId&&expected.callStartedAt===actual.callStartedAt;
  const loadController=()=>import(chrome.runtime.getURL("extension/tra-opi/live-controller.mjs"));
  async function availability(expected){
    const context=await requestOpiSource("SIGNAL_OPI_SOURCE_CONTEXT");
    if(!matches(expected,context))return deny(context.reasonCode||"identity-lost");
    let client;
    try{
      const mod=await loadController();
      client=mod.createPortClient(chrome.runtime.connect({name:mod.PORT}));
      const r=await client.request("availability",{}, {timeoutMs:3000});
      return {ok:true,configured:r.configured===true,grantAvailable:r.grantAvailable===true,active:r.active===true};
    }catch{return deny("provider-unavailable");}finally{client?.close();}
  }
  chrome.runtime.onMessage?.addListener((message,sender,reply)=>{
    if(message?.type!=="SIGNAL_OPI_VIEW_STATUS")return;
    if(!trustedView(sender)||!currentCallId()){reply(deny("capture-permission"));return false;}
    void availability(message.binding).then(reply,()=>reply(deny("provider-unavailable")));
    return true;
  });
  let activeView=null;
  chrome.runtime.onConnect?.addListener(port=>{
    if(port?.name!==VIEW_PORT)return;
    if(!trustedView(port.sender)||!currentCallId()||activeView){try{port.disconnect();}catch{}return;}
    let closed=false,started=false,controller=null,queued=null,outstanding=0,serial=0,ackTimer=null;
    const abort=new AbortController();
    function close(reason="operator-stop",notify=true){
      if(closed)return;
      closed=true;clearTimeout(ackTimer);queued=null;outstanding=0;
      if(activeView===port)activeView=null;
      window.removeEventListener("pagehide",onPageHide);
      abort.abort();try{controller?.stop(reason);}catch{}controller=null;
      if(notify)try{port.postMessage({type:"stopped",reasonCode:reason});}catch{}
      try{port.disconnect();}catch{}
    }
    function onPageHide(){close("identity-lost");}
    function flush(){
      if(closed||outstanding||!queued)return;
      const snapshot=queued;queued=null;outstanding=++serial;
      // One outstanding immutable snapshot, one coalesced latest snapshot.
      // A hung view stops only ASR; no unbounded message/DOM backlog.
      ackTimer=setTimeout(()=>close("timeout"),10000);
      try{port.postMessage({type:"snapshot",sequence:outstanding,snapshot});}catch{close("identity-lost",false);}
    }
    async function start(expected){
      const context=await requestOpiSource("SIGNAL_OPI_SOURCE_CONTEXT");
      if(closed||!matches(expected,context))throw Object.assign(Error("identity-lost"),{code:"identity-lost"});
      const mod=await loadController();
      if(closed)return;
      const session=await mod.startDocumentOpiSession({explicitStart:true,signal:abort.signal,
        openPort:()=>chrome.runtime.connect({name:mod.PORT}),
        resolveSources:async()=>{
          const result=await resolveSources();
          return result.ok&&api.same(context,result.context)?result:deny(result.reasonCode||"identity-lost");
        },
        sourceStillCurrent:(meta,sources)=>{
          if(closed||currentCallId()!==context.callId||meta.documentId!==context.documentId||meta.tabId!==context.tabId||meta.callStartedAt!==context.callStartedAt)return false;
          const observed={ok:true,micGuardActive:true,outgoingTrackIds:[sources[0].track.id],renderedTrackIds:sources.slice(1).map(s=>s.track.id)};
          const check=api.resolveDocumentTracks(document,observed);
          return check.ok&&check.sources.length===sources.length&&check.sources.every((s,i)=>s.track===sources[i].track);
        },
        subscribeState:fn=>{chrome.storage.onChanged.addListener(fn);return()=>chrome.storage.onChanged.removeListener(fn);},
        workletUrl:chrome.runtime.getURL("extension/tra-opi/pcm-worklet.js"),
        onSnapshot:snapshot=>{if(!closed){queued=snapshot;flush();}},
        onStop:reason=>close(reason)
      });
      if(closed){session.stop("identity-lost");return;}
      controller=session;
    }
    activeView=port;
    window.addEventListener("pagehide",onPageHide,{once:true});
    port.onDisconnect.addListener(()=>close("identity-lost",false));
    port.onMessage.addListener(message=>{
      if(closed)return;
      if(message?.op==="stop"){close();return;}
      if(message?.op==="ack"&&message.sequence===outstanding&&outstanding){
        clearTimeout(ackTimer);outstanding=0;flush();return;
      }
      if(message?.op==="assign"&&controller&&typeof message.id==="string"&&message.id.length<=512&&["CLIENTE","LEP"].includes(message.role)){
        controller.assignRole(message.id,message.role);return;
      }
      if(message?.op!=="start"||message.explicitStart!==true||started){close("capture-permission");return;}
      started=true;
      void start(message.binding).catch(e=>close(e?.code||"capture-permission"));
    });
  });
})(globalThis);
