// Read-only source identity. This is NOT authorization to capture or send audio.
(function(root){
 "use strict";
 const origin="https://app.cloudinterpreter.com";
 const validId=v=>typeof v==="string"&&/^[A-Za-z0-9._~-]{1,160}$/.test(v);
 const deny=reasonCode=>({ok:false,reasonCode,captureAuthorized:false,rolesVerified:false});
 function callId(url){
   try{const u=new URL(url);if(u.origin!==origin||u.username||u.password)return null;
     const m=/^\/call\/([^/?#]+)\/?$/.exec(u.pathname);return m&&validId(m[1])?m[1]:null;
   }catch{return null;}
 }
 function bind({sender,tab,state,extensionId,labLocked}){
   if(labLocked===true)return deny("lab-active");
   if(!sender||sender.id!==extensionId||sender.frameId!==0||sender.documentLifecycle!=="active"||
     sender.origin!==origin||!validId(sender.documentId)||!Number.isSafeInteger(sender.tab?.id)||sender.tab.id<0)
     return deny("source-sender");
   const id=callId(sender.url);
   if(!id||!tab||tab.id!==sender.tab.id||callId(sender.tab.url)!==id||callId(tab.url)!==id||
      (tab.pendingUrl&&callId(tab.pendingUrl)!==id)||tab.discarded===true)return deny("source-route");
   if(!state||state.callId!==id||state.callSourceTabId!==tab.id||typeof state.callStartedAt!=="string"||
      !Number.isFinite(Date.parse(state.callStartedAt))||state.pendingCallEnd)return deny("call-not-attested");
   const mic=state.microphoneMuted===false&&state.microphoneOutputMuted===false&&
     state.microphoneMuteStatus==="applied"&&state.microphoneOutputStatus==="applied"&&
     Number.isSafeInteger(state.microphoneOutputSenderCount)&&state.microphoneOutputSenderCount>0&&
     Number.isSafeInteger(state.microphoneOutputTrackCount)&&state.microphoneOutputTrackCount>0;
   return {ok:true,callId:id,tabId:tab.id,documentId:sender.documentId,callStartedAt:state.callStartedAt,
     microphoneAllowed:mic,captureAuthorized:false,rolesVerified:false};
 }
 function same(a,b){return !!(a?.ok&&b?.ok&&a.callId===b.callId&&a.tabId===b.tabId&&
   a.documentId===b.documentId&&a.callStartedAt===b.callStartedAt);}
 // Serialized by chrome.scripting.executeScript without closure variables.
 // Do not call getSenders() (MIC guard wraps it), change/clone tracks, create
 // a MediaStream, play a media element, or start audio/API capture here.
 function probe(expectedCallId){
   const safe=v=>typeof v==="string"&&/^[A-Za-z0-9._~-]{1,160}$/.test(v);
   if(window!==window.top||location.origin!=="https://app.cloudinterpreter.com"||
     !safe(expectedCallId)||location.pathname.replace(/\/$/,"")!=="/call/"+expectedCallId)
     return {ok:false,reasonCode:"source-route"};
   const outgoing=new Set(),rendered=new Set();
   const guard=window.__SIGNAL_INTERPRETER_MAIN_MIC_GUARD_V1__;
   const guardActive=guard?.version==="2.0"&&guard.active===true&&guard.emergencyReleased!==true&&guard.senders instanceof Set;
   const audio=t=>t?.kind==="audio"&&t.readyState==="live"&&safe(t.id);
   if(guardActive)for(const sender of guard.senders){try{const t=sender.track;if(audio(t))outgoing.add(t.id);}catch{}}
   for(const element of document.querySelectorAll("audio,video")){
     try{const stream=element.srcObject;if(!stream||typeof stream.getAudioTracks!=="function")continue;
       for(const t of stream.getAudioTracks())if(audio(t)&&!outgoing.has(t.id))rendered.add(t.id);
     }catch{}
   }
   return {ok:true,guardActive,outgoing:[...outgoing],rendered:[...rendered]};
 }
 function topology(value){
   if(!value?.ok||typeof value.guardActive!=="boolean"||!Array.isArray(value.outgoing)||!Array.isArray(value.rendered))return deny("source-probe");
   const clean=xs=>xs.length<=8&&xs.every(validId)&&new Set(xs).size===xs.length?xs.slice():null;
   const outgoing=clean(value.outgoing),rendered=clean(value.rendered);
   if(!outgoing||!rendered||outgoing.some(x=>rendered.includes(x))||(!value.guardActive&&outgoing.length))return deny("source-probe");
   return {ok:true,micGuardActive:value.guardActive,outgoingTrackIds:outgoing,renderedTrackIds:rendered,
     outboundCandidate:outgoing.length===1,remoteTopology:rendered.length===1?"single-or-mixed":rendered.length===2?"two-candidates":"unresolved",
     // Neither a rendering element nor an existing sender establishes participant identity.
     rolesVerified:false,captureAuthorized:false};
 }
 // Resolve object references in the extension's isolated world. A visible
 // media object alone is NOT evidence of a participant's identity or permission.
 function resolveDocumentTracks(doc,observed){
   if(!observed?.ok||observed.micGuardActive!==true||!Array.isArray(observed.outgoingTrackIds)||
      !Array.isArray(observed.renderedTrackIds)||observed.outgoingTrackIds.length!==1||
      observed.renderedTrackIds.length<1||observed.renderedTrackIds.length>2)return deny("source-topology-unresolved");
   const mic=observed.outgoingTrackIds[0],remotes=[...observed.renderedTrackIds].sort(),ids=[mic,...remotes];
   if(!ids.every(validId)||new Set(ids).size!==ids.length)return deny("source-topology-unresolved");
   const objects=new Map();
   try{
     for(const element of doc.querySelectorAll("audio,video")){
       const stream=element.srcObject;
       if(!stream||typeof stream.getAudioTracks!=="function")continue;
       for(const t of stream.getAudioTracks()){
         if(!ids.includes(t?.id)||t.kind!=="audio"||t.readyState!=="live")continue;
         if(objects.has(t.id)&&objects.get(t.id)!==t)return deny("source-track-collision");
         objects.set(t.id,t);
       }
     }
   }catch{return deny("source-unavailable");}
   if(!objects.has(mic))return deny("outgoing-track-reference-unavailable");
   if(remotes.some(id=>!objects.has(id)))return deny("remote-track-reference-unavailable");
   return {ok:true,captureAuthorized:false,rolesVerified:false,sources:[
     {id:"mic",kind:"microphone",track:objects.get(mic)},
     ...remotes.map((id,i)=>({id:"remote-"+(i+1),kind:"remote",track:objects.get(id)}))
   ]};
 }
 root.SignalOpiSource=Object.freeze({bind,same,probe,topology,resolveDocumentTracks});
})(globalThis);
