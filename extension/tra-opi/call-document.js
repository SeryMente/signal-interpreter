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
  root.SignalOpiCallDocument=Object.freeze({readContext:()=>requestOpiSource("SIGNAL_OPI_SOURCE_CONTEXT"),probe:()=>requestOpiSource("SIGNAL_OPI_SOURCE_PROBE"),resolveSources,getR04Host});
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
  // R04 host lives in this isolated call document only. The OVE integration
  // supplies the authenticated tab claim/gesture adapter. It cannot supply
  // source authority, grants, tokens for the provider, or startController.
  let r04HostPromise=null,r04Integration=null,r04Busy=false,r04Binding=null,r04Controller=null,r04HasPendingErasure=()=>false;
  let r04DocumentRetired=false,r04RevokeHost=()=>{};
  // Retire before async imports/context/grants can resolve, including bfcache.
  // Never revive an old isolated document or start a session from page events.
  window.addEventListener("pagehide",()=>{r04DocumentRetired=true;r04RevokeHost()},{once:true});
  function getR04Host(integration){
    if(r04DocumentRetired)return Promise.reject(Error("identity-lost"));
    if(r04HostPromise)return integration===r04Integration?r04HostPromise:Promise.reject(Error("integration-already-bound"));
    if(typeof integration?.authorizeClaim!=="function"||typeof integration?.authorizeAction!=="function")return Promise.reject(Error("view-authority-required"));
    r04Integration=integration;
    r04HostPromise=(async()=>{
      const [mod,view,wire]=await Promise.all([loadController(),import(chrome.runtime.getURL("extension/tra-opi/session-view-owner.mjs")),import(chrome.runtime.getURL("extension/tra-opi/view-wire.mjs"))]);
      const proofs=new WeakSet(),grantGestures=new WeakSet();let activeAttempt=null,availabilityAbort=null;
      // Availability is an explicit local read, not grant acquisition, proof
      // of media availability, or a command to start. Never run it on heartbeat.
      const availabilityResult=(state,reasonCode=null)=>Object.freeze({state,reasonCode,captureVerified:false,providerVerified:false});
      const availabilityErrors=new Set(["source-route","source-sender","source-unavailable","call-not-attested","lab-active","identity-lost","timeout","provider-unavailable","capture-permission","cancelled"]);
      const cleanAvailabilityError=(code,fallback)=>availabilityErrors.has(code)?code:fallback;
      const terminalStages=new Set(["PROVIDER_UNCONFIGURED","GRANT_MISSING","SOURCE_UNAVAILABLE","REVOKED","STOPPED","VIEW_CLEANUP_UNVERIFIED","FAILED"]);
      function finishAttempt(a){
        if(!a||a!==activeAttempt)return;
        activeAttempt=null;r04Binding=null;r04Controller=null;
        try{a.sink?.revoke()}catch{}
        a.sink=null;
      }
      function attemptFor(context){
        const a={context,sink:null};activeAttempt=a;
        // The authenticated integration binds OBS's own fresh private epoch
        // closures per attempt. No session/call IDs or snapshots are supplied.
        try{
          const sink=integration.bindObservation?.();
          if(sink&&typeof sink.onTechnicalState==="function"&&typeof sink.onHealth==="function"&&typeof sink.revoke==="function"){
            if(activeAttempt===a&&!r04DocumentRetired)a.sink=sink;
            else sink.revoke();
          }
        }catch{}
        return a;
      }
      function emitTechnical(a,v){if(a&&a===activeAttempt)try{a.sink?.onTechnicalState(v)}catch{}}
      function emitHealth(h){
        const a=activeAttempt;if(!a)return;
        try{a.sink?.onHealth(h)}catch{}
        // VIEW_FAILURE can mean only a failed staged view; committed-view
        // failure is terminal only when the controller has stopped.
        if(terminalStages.has(h.stage)||h.stage==="VIEW_FAILURE"&&!r04Controller)finishAttempt(a);
      }
      const issue=extra=>{const p=Object.freeze({isTrusted:true,...extra});proofs.add(p);return p};
      const current=b=>!r04DocumentRetired&&!!b&&!!activeAttempt&&currentCallId()===b.callId&&r04Controller?.isViewCurrent()===true&&api.same(activeAttempt.context,{...b,ok:true})===true;
      // Direct cached callbacks are deliberately not reused across attempts.
      const owner=view.createOpiViewOwner({
        authorizeStart:(c,p)=>!r04DocumentRetired&&!!activeAttempt&&proofs.has(p)&&p.explicitStart===true&&api.same(c,activeAttempt.context)===true,
        authorizeView:(b,_op,p)=>proofs.has(p)&&current(b),
        authorityCurrent:current,onHealth:emitHealth,
        startController:async({context,signal,onSnapshot,onStop})=>{
          const a=activeAttempt;
          if(!a||r04DocumentRetired||signal.aborted||!api.same(a.context,context))throw Object.assign(Error("identity-lost"),{code:"identity-lost"});
          const ctl=await mod.startDocumentOpiSession({
            explicitStart:true,signal,openPort:()=>chrome.runtime.connect({name:mod.PORT}),
            resolveSources:async()=>{if(activeAttempt!==a||r04DocumentRetired)return deny("identity-lost");const r=await resolveSources();return activeAttempt===a&&!r04DocumentRetired&&r.ok&&api.same(context,r.context)?r:deny(r.reasonCode||"identity-lost")},
            sourceStillCurrent:(meta,sources)=>{
              if(activeAttempt!==a||r04DocumentRetired||currentCallId()!==context.callId||meta.documentId!==context.documentId||meta.tabId!==context.tabId||meta.callStartedAt!==context.callStartedAt)return false;
              const observed={ok:true,micGuardActive:true,outgoingTrackIds:[sources[0].track.id],renderedTrackIds:sources.slice(1).map(s=>s.track.id)};
              const check=api.resolveDocumentTracks(document,observed);
              return check.ok&&check.sources.length===sources.length&&check.sources.every((s,i)=>s.track===sources[i].track)
            },
            subscribeState:fn=>{chrome.storage.onChanged.addListener(fn);return()=>chrome.storage.onChanged.removeListener(fn)},
            workletUrl:chrome.runtime.getURL("extension/tra-opi/pcm-worklet.js"),
            onSnapshot:s=>{if(activeAttempt===a&&!r04DocumentRetired)onSnapshot(s)},onTechnicalState:v=>emitTechnical(a,v),
            onStop:code=>{if(activeAttempt!==a)return;r04Binding=null;r04Controller=null;onStop(code)}
          });
          if(activeAttempt!==a||r04DocumentRetired||signal.aborted){ctl.stop("cancelled");throw Object.assign(Error("cancelled"),{code:"cancelled"})}
          r04Controller=ctl;return ctl
        }
      });
      const producer=wire.createOpiWireProducer({owner,authorizeClaim:x=>proofs.has(x.proof)&&current(x.binding),onCleanup:x=>{try{integration.onCleanup?.(x)}catch{}}});
      r04HasPendingErasure=producer.hasPendingErasure;
      const live=b=>!!r04Binding&&wire.equalViewBinding(b,r04Binding)&&current(b);
      const gesture=e=>typeof Event==="function"&&e instanceof Event&&e.isTrusted===true;
      const permitted=(b,op,proof,details)=>{if(op!=="verifyRemoval"&&!live(b))return false;try{return integration.authorizeAction(b,op,proof,details)===true}catch{return false}};
      r04RevokeHost=()=>{availabilityAbort?.abort();owner.revoke();finishAttempt(activeAttempt)};
      if(r04DocumentRetired)r04RevokeHost();
      // A fresh local gesture may prepare exact non-audio metadata for an
      // independently authorized issuer. Never publish to menu/OBS, DOM,
      // clipboard, storage or an endpoint; the caller retains it privately.
      async function prepareGrantRequest(event){return inspectAvailability(event,true)}
      async function checkAvailability(event){return inspectAvailability(event,false)}
      async function inspectAvailability(event,prepareGrant){
        if(!gesture(event))return availabilityResult("DENIED","capture-permission");
        if(r04DocumentRetired)return availabilityResult("UNAVAILABLE","identity-lost");
        if(producer.hasPendingErasure())return availabilityResult("UNAVAILABLE","view-unavailable");
        if(r04Busy)return availabilityResult("BUSY","session-active");
        if(activeView||r04Binding)return availabilityResult("SESSION_PRESENT","session-active");
        if(prepareGrant){
          if(grantGestures.has(event))return availabilityResult("DENIED","capture-permission");
          grantGestures.add(event);
        }
        r04Busy=true;
        const abort=new AbortController();availabilityAbort=abort;let client=null;
        try{
          const context=await requestOpiSource("SIGNAL_OPI_SOURCE_CONTEXT");
          if(r04DocumentRetired||abort.signal.aborted)return availabilityResult("UNAVAILABLE","identity-lost");
          if(!context?.ok)return availabilityResult("UNAVAILABLE",cleanAvailabilityError(context?.reasonCode,"source-unavailable"));
          client=mod.createPortClient(chrome.runtime.connect({name:mod.PORT}));
          const reply=await client.request("availability",{}, {signal:abort.signal,timeoutMs:3000});
          if(r04DocumentRetired||abort.signal.aborted)return availabilityResult("UNAVAILABLE","identity-lost");
          // Recheck exact call/document after asynchronous broker read. Never
          // reuse a status from the previous document or another session.
          const fresh=await requestOpiSource("SIGNAL_OPI_SOURCE_CONTEXT");
          if(r04DocumentRetired||abort.signal.aborted||!api.same(context,fresh))return availabilityResult("UNAVAILABLE","identity-lost");
          if(typeof reply?.configured!=="boolean"||typeof reply?.grantAvailable!=="boolean"||typeof reply?.active!=="boolean")return availabilityResult("UNAVAILABLE","provider-unavailable");
          if(!reply.configured)return availabilityResult("UNAVAILABLE","provider-unconfigured");
          if(reply.active)return availabilityResult("SESSION_PRESENT","session-active");
          if(!reply.grantAvailable){
            if(!prepareGrant)return availabilityResult("UNAVAILABLE","grant-missing");
            const {startMetadata}=await import(chrome.runtime.getURL("extension/tra-opi/relay-client.mjs"));
            if(r04DocumentRetired||abort.signal.aborted)return availabilityResult("UNAVAILABLE","identity-lost");
            const resolved=await resolveSources();
            if(r04DocumentRetired||abort.signal.aborted)return availabilityResult("UNAVAILABLE","identity-lost");
            if(!resolved.ok){
              const sourceErrors=new Set(["source-topology-unresolved","source-track-changed","source-track-collision","outgoing-track-reference-unavailable","remote-track-reference-unavailable"]);
              return availabilityResult("UNAVAILABLE",sourceErrors.has(resolved.reasonCode)?resolved.reasonCode:cleanAvailabilityError(resolved.reasonCode,"source-unavailable"));
            }
            if(!api.same(context,resolved.context))return availabilityResult("UNAVAILABLE","identity-lost");
            const binding=startMetadata({...resolved.context,sources:resolved.sources.map(s=>({id:s.id,kind:s.kind,trackId:s.track.id}))});
            // The source snapshot is not authority; the signed preflight must
            // independently attest every source, policy and current binding.
            for(const source of binding.sources)Object.freeze(source);
            Object.freeze(binding.sources);Object.freeze(binding);
            return Object.freeze({...availabilityResult("GRANT_REQUEST_PREPARED"),binding})
          }
          // A grant is only present in worker memory: independent server
          // validation and source topology are still unverified.
          return availabilityResult("PREFLIGHT_REQUIRED");
        }catch(e){return availabilityResult("UNAVAILABLE",r04DocumentRetired||abort.signal.aborted?"identity-lost":cleanAvailabilityError(e?.code,"provider-unavailable"))}
        finally{try{client?.close()}catch{}if(availabilityAbort===abort)availabilityAbort=null;r04Busy=false}
      }
      async function start(event){
        if(r04DocumentRetired)return deny("identity-lost");
        if(producer.hasPendingErasure())return deny("view-unavailable");
        if(!gesture(event)||activeView||r04Busy||r04Binding)return deny("capture-permission");
        r04Busy=true;let a=null;
        try{
          const context=await requestOpiSource("SIGNAL_OPI_SOURCE_CONTEXT");
          if(r04DocumentRetired)return deny("identity-lost");
          if(!context?.ok)return context;
          a=attemptFor(context);
          if(r04DocumentRetired||activeAttempt!==a)return deny("identity-lost");
          const r=await owner.start({context,proof:issue({explicitStart:true})});
          if(r.ok){if(r04DocumentRetired||activeAttempt!==a){owner.revoke();return deny("identity-lost")}r04Binding=Object.freeze({...r.binding})}
          return r
        }finally{if(a&&!r04Binding)finishAttempt(a);r04Busy=false}
      }
      function connectView(x){
        if(!live(x?.binding))return null;
        let authorized=false;try{authorized=integration.authorizeClaim(x)===true}catch{}
        if(!authorized)return null;
        const verifyErasure=typeof integration.verifyErasure==="function"?(receipt,identity)=>integration.verifyErasure(receipt,identity):undefined;
        const v=producer.connect({...x,verifyErasure,proof:issue({})});
        if(!v)return null;
        return Object.freeze({receive:v.receive,ready:v.ready,erasureVerified:v.erasureVerified,disconnect:v.disconnect})
      }
      function action(b,token,op,proof,details){
        if(!permitted(b,op,proof,details))return false;
        const v=producer.get(token);if(!v||!v.matches(b))return false;
        if(op==="requestErasure")return v.requestErasure(issue({}));
        if(op==="verifyRemoval")return v.verifyRemoval();
        if(op==="assign")return v.assign(details?.id,details?.role,issue({}));
        if(op==="commit")return v.commit(issue({}));
        if(op==="rollback")return v.rollback(issue({}));
        if(op==="expectClose")return v.expectClose();
        if(op==="cancelClose")return v.cancelClose();
        if(op==="confirmedClose")return v.confirmedClose(issue({}));
        return false
      }
      function stop(event){return gesture(event)&&!!r04Binding&&owner.stop({binding:r04Binding,proof:issue({explicitStop:true})})}
      return Object.freeze({start,stop,checkAvailability,prepareGrantRequest,connectView,action,getBinding:()=>live(r04Binding)?{...r04Binding}:null,getHealth:owner.getHealth,getCleanup:producer.getCleanup})
    })();
    return r04HostPromise
  }

  chrome.runtime.onConnect?.addListener(port=>{
    if(port?.name!==VIEW_PORT)return;
    if(r04DocumentRetired||!trustedView(port.sender)||!currentCallId()||activeView||r04Busy||r04Binding||r04HasPendingErasure()){try{port.disconnect();}catch{}return;}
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
