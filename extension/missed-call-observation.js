/* Missed Calls: passive official notice observer and forensic monitor. No call-control actions. */
(function(root){
"use strict";
const ORIGIN="https://app.cloudinterpreter.com", REV="mc-4", KEY="siMissedCallJournalV1", ALARM="si-missed-call-watchdog-v1", OUTBOX="siMCNoticeOutboxV1_";
const STAGE=/^(?:INCOMING_|CONNECT_|AUTO_ANSWER_|ANSWER_FLOW_ROUTE_CONFIRMED|CALL_ROUTE_ENTERED|MC_CONNECT_DISPATCH_OBSERVED)/;
const TERMINAL=new Set(["ANSWER_FLOW_ROUTE_CONFIRMED","INCOMING_ATTEMPT_ANSWERED","INCOMING_ATTEMPT_UNCONFIRMED","CONNECT_FLOW_FAILED_NO_CALL_ROUTE","CONNECT_ROUTE_TIMEOUT","CONNECT_ERROR"]);
const ALLOWED_SCREENS=new Set(["PROFILE","APPOINTMENTS","STATISTICS","CALL","RATING","OTHER"]);
const methods=new Set(["mutation","poll","watchdog","startup","visibility"]);
const now=()=>new Date().toISOString();
const clamp=(n,max)=>typeof n==="number"&&Number.isFinite(n)&&n>=0&&n<=max?n:null;
const id=v=>typeof v==="string"&&/^[a-zA-Z0-9_-]{8,128}$/.test(v)?v:null;
const finiteDate=v=>typeof v==="string"&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(v)&&Number.isFinite(Date.parse(v));
const pad=n=>String(n).padStart(2,"0");
function screen(url){
  try{const u=new URL(url);if(u.origin!==ORIGIN)return null;const p=u.pathname;
    if(/^\/(?:auth|login|signin)(?:\/|$)/i.test(p))return null;
    if(/^\/call(?:\/|$)/i.test(p))return "CALL";
    if(/^\/(?:rating|rate)(?:\/|$)/i.test(p))return "RATING";
    if(/\/(?:appointments?|scheduled)(?:\/|$)/i.test(p))return "APPOINTMENTS";
    if(/\/(?:statistics|logs)(?:\/|$)/i.test(p))return "STATISTICS";
    if(/^\/profile(?:\/|$)/i.test(p))return "PROFILE";
    return "OTHER";
  }catch(_){return null;}
}
function validDate(y,m,d){if(y<2000||y>2100||m<1||m>12||d<1||d>31)return false;const a=new Date(Date.UTC(y,m-1,d));return a.getUTCMonth()===m-1&&a.getUTCDate()===d;}
function stamp(text){
  if(typeof text!=="string"||text.length>260)return null;
  const s=text.replace(/\u00a0/g," ").replace(/\s+/g," ").trim();
  // Exact singular platform label. No inference from a dialog, timeout, statistics or click.
  const title=/^Missed Call\b(?!s)\s*[:\u2013\u2014-]?\s*/i.exec(s);
  if(!title)return null;
  const tail=s.slice(title[0].length).replace(/^at\s+/i,"").replace(/\s+at\s+/i," ").replace(/\s+(?:×|Close)$/i,"").trim();
  let m,year,a,b,order,day=null,rest;
  if((m=/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:T|\s+|,\s*)(.*)$/.exec(tail))){
    year=+m[1];a=+m[2];b=+m[3];order="YMD";rest=m[4];if(!validDate(year,a,b))return null;day=year+"-"+pad(a)+"-"+pad(b);
  }else if((m=/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})(?:\s+|,\s*)(.*)$/.exec(tail))){
    a=+m[1];b=+m[2];year=+m[3];rest=m[4];const mdy=validDate(year,a,b),dmy=validDate(year,b,a);if(!mdy&&!dmy)return null;order=mdy&&dmy?"AMBIGUOUS":mdy?"MDY":"DMY";if(order!=="AMBIGUOUS")day=year+"-"+pad(mdy?a:b)+"-"+pad(mdy?b:a);
  }else{
    const months=["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"];
    m=/^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})(?:\s+|,\s*)(.*)$/.exec(tail);
    let mo=m&&months.indexOf(m[1].slice(0,3).toLowerCase())+1;
    if(m&&mo){year=+m[3];a=mo;b=+m[2];order="YMD";rest=m[4];}
    else{m=/^(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})(?:\s+|,\s*)(.*)$/.exec(tail);mo=m&&months.indexOf(m[2].slice(0,3).toLowerCase())+1;if(!m||!mo)return null;year=+m[3];a=mo;b=+m[1];order="YMD";rest=m[4];}
    if(!validDate(year,a,b))return null;day=year+"-"+pad(a)+"-"+pad(b);
  }
  m=/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AP]\s*\.?\s*M\s*\.?)?\s*(Z|[+-]\d{2}:\d{2})?$/i.exec(rest.trim());
  if(!m)return null;
  let h=+m[1],minute=+m[2],second=m[3]===undefined?null:+m[3],amp=(m[4]||"").replace(/[.\s]/g,"").toUpperCase(),zone=(m[5]||"").toUpperCase();
  if(minute>59||(second!==null&&second>59)||h>23||(amp&&(h<1||h>12)))return null;
  if(amp)h=(h%12)+(amp==="PM"?12:0);
  if(zone&&zone!=="Z"&&(+zone.slice(1,3)>23||+zone.slice(4,6)>59))return null;
  // Re-encode only validated date/time components; never store surrounding DOM text.
  const time=pad(h)+":"+pad(minute)+(second===null?"":":"+pad(second));
  const stampText=(day||pad(a)+"/"+pad(b)+"/"+year)+" "+time+(zone?" "+zone:"");
  return {stampText,day,order,precision:second===null?"MINUTE":"SECOND",zone:zone||"UNSPECIFIED",year,dateA:a,dateB:b,hour:h,minute,second};
}
function validNotice(v){
  if(!v||typeof v.stampText!=="string"||v.stampText.length>40||!["YMD","MDY","DMY","AMBIGUOUS"].includes(v.order))return null;
  const p=stamp("Missed Call "+v.stampText);
  if(!p||p.stampText!==v.stampText||p.day!==v.day||p.precision!==v.precision)return null;
  return {...p,order:v.order,nativeId:id(v.nativeId),surface:["SEMANTIC","POSITIONED"].includes(v.surface)?v.surface:null};
}
function visible(el,win){
  try{const r=el.getBoundingClientRect(),style=win.getComputedStyle(el);return r.width>0&&r.height>0&&r.right>0&&r.bottom>0&&r.left<win.innerWidth&&r.top<win.innerHeight&&style.display!=="none"&&style.visibility!=="hidden"&&style.opacity!=="0"&&!el.closest("[hidden],[aria-hidden=true],#signal-interpreter-earnings-overlay,#signal-interpreter-quick-autoanswer-widget");}catch(_){return false;}
}
function topRight(el,win){
  try{const r=el.getBoundingClientRect();return visible(el,win)&&r.right>=win.innerWidth*.68&&r.left>=win.innerWidth*.35&&r.top<=Math.min(win.innerHeight*.42,320)&&r.height<=320&&r.width<=Math.min(win.innerWidth,820);}catch(_){return false;}
}
function candidate(el,win){
  if(!el||!el.closest||el.closest("button,a,input,textarea,table,nav,script,style,[contenteditable=true]"))return null;
  let label=el,unresolved=false;
  for(let i=0;label&&i<5;i++,label=label.parentElement){
    if(label.tagName==="BODY"||label.tagName==="HTML")break;
    const raw=String(label.innerText||label.textContent||"").trim();
    if(raw.length>260)break;
    if(!/^Missed Call\b(?!s)/i.test(raw))continue;
    const p=stamp(raw);
    let box=label,found=null;
    for(let j=0;box&&j<5;j++,box=box.parentElement){
      if(box.tagName==="BODY"||box.tagName==="HTML")break;
      if(!topRight(box,win))continue;
      let semantic=false,positioned=false;
      try{semantic=box.matches('[role="alert"],[role="status"],[aria-live],[data-sonner-toast],[data-toast],[data-notification-id],[class*="toast" i],[class*="notification" i]');positioned=/^(fixed|absolute|sticky)$/.test(win.getComputedStyle(box).position);}catch(_){}
      if(semantic||positioned){found={box,surface:semantic?"SEMANTIC":"POSITIONED"};break;}
    }
    if(found&&p)return {notice:{...p,nativeId:id(found.box.getAttribute("data-notification-id")),surface:found.surface},element:found.box};
    if(found)unresolved=true;
  }
  return unresolved?{unresolved:true}:null;
}
function scan(doc,win,roots){
  const start=win.performance.now(),nodes=new Set(),notices=[],seen=new Set();let scanned=0,unresolved=0,truncated=false;
  const add=el=>{if(!el||nodes.has(el))return;nodes.add(el);if(++scanned>2200||win.performance.now()-start>18){truncated=true;return;}const c=candidate(el,win);if(c?.unresolved){unresolved++;return;}if(c&&!seen.has(c.element)){seen.add(c.element);notices.push(c.notice);}};
  try{
    const targets=roots?.length?roots:[doc.body||doc.documentElement];
    for(const target of targets){
      if(!target)continue;
      const el=target.nodeType===3?target.parentElement:target;if(!el)continue;
      add(el);
      const walker=doc.createTreeWalker(el,4);
      let n;while(!truncated&&(n=walker.nextNode())){if(/^\s*Missed Call\b(?!s)/i.test(n.nodeValue||""))add(n.parentElement);if(++scanned>2200||win.performance.now()-start>18){truncated=true;break;}}
      if(truncated)break;
    }
  }catch(_){return {notices,unresolved,scanComplete:false,scanError:true,scanDurationMs:Math.max(0,win.performance.now()-start),scanned};}
  return {notices,unresolved,scanComplete:!truncated,scanError:false,scanDurationMs:Math.max(0,win.performance.now()-start),scanned};
}

async function scanDocument(doc,win){
  const started=win.performance.now(),notices=[],seen=new Set();let scanned=0,unresolved=0,scanComplete=true,scanError=false;
  const inspect=el=>{const c=candidate(el,win);if(c?.unresolved){unresolved++;return;}if(c?.notice&&!seen.has(c.element)){seen.add(c.element);notices.push(c.notice);}};
  try{
    // A semantic sweep reaches toasts even when a very large DOM delays the text sweep.
    const semantic=doc.querySelectorAll?.('[role="alert"],[role="status"],[aria-live],[data-sonner-toast],[data-toast],[data-notification-id],[class*="toast" i],[class*="notification" i]')||[];
    let sliceAt=win.performance.now(),steps=0;
    const yieldIfNeeded=async()=>{if(++steps>=256||win.performance.now()-sliceAt>=6){await new Promise(r=>win.setTimeout(r,0));sliceAt=win.performance.now();steps=0;}return win.performance.now()-started<2000;};
    for(const el of semantic){if(/^\s*Missed Call\b(?!s)/i.test(el.innerText||el.textContent||""))inspect(el);if(!await yieldIfNeeded()){scanComplete=false;break;}}
    if(scanComplete){
      const walker=doc.createTreeWalker(doc.body||doc.documentElement,4);let node;
      while((node=walker.nextNode())){scanned++;if(/^\s*Missed Call\b(?!s)/i.test(node.nodeValue||""))inspect(node.parentElement);if(!await yieldIfNeeded()){scanComplete=false;break;}}
    }
  }catch(_){scanComplete=false;scanError=true;}
  if(doc.readyState==="loading"||!doc.body)scanComplete=false;
  return {notices,unresolved,scanned,scanComplete,scanError,scanDurationMs:Math.max(0,win.performance.now()-started)};
}


function pollScheduler(win,fn,ms=2000){
  let active=true,timer=null,channel=null;
  const schedule=()=>{if(!active||timer!==null)return;timer=win.setTimeout(()=>{timer=null;if(!active)return;try{Promise.resolve(fn()).catch(()=>{});}catch(_){}if(active){if(channel)channel.port2.postMessage(0);else schedule();}},ms);};
  if(typeof win.MessageChannel==="function"){channel=new win.MessageChannel();channel.port1.onmessage=schedule;}
  schedule();
  return {stop(){active=false;if(timer!==null)win.clearTimeout(timer);timer=null;if(channel){channel.port1.close();channel.port2.close();}}};
}

function startContent(win,doc,chrome){
  const permit=win.__SI_MC_RECOVERY_PERMIT__;if(permit){try{delete win.__SI_MC_RECOVERY_PERMIT__;const u=new URL(win.location.href);if(u.origin!==ORIGIN||u.origin!==permit.origin||u.pathname!==permit.path||/^\/call(?:\/|$)/.test(u.pathname)||!Number.isFinite(permit.expiresAt)||Date.now()>=permit.expiresAt||win.__SI_MC_OBSERVER_V1__)return;}catch(_){return;}}
  if(win.top!==win||!screen(win.location.href)||win.__SI_MC_OBSERVER_V1__?.active&&win.__SI_MC_OBSERVER_V1__?.revision===REV)return;
  const marker={active:true,pageId:crypto.randomUUID(),revision:REV};win.__SI_MC_OBSERVER_V1__=marker;
  let observer=null,interval=null,timer=null,pending=[],lastPoll=0,lastReport=0,lastState="",lastSend=0,sendFailures=0,pollGapMs=0,seq=0,flight=Promise.resolve(),enabled=true,queued=0,fullFlight=null;
  function send(payload){
    const msg={type:"SI_MC_REPORT_V1",report:{...payload,reportId:marker.pageId+"-"+(++seq),pageId:marker.pageId,screen:screen(win.location.href),revision:REV,observedAt:now(),monotonicMs:Math.round(win.performance.now()*1000)/1000,online:win.navigator.onLine,visibility:doc.visibilityState,mutationActive:!!observer,pollActive:!!interval,pollGapMs,sendFailures,mainRuntimeActive:win.__SIGNAL_INTERPRETER_CLOUD_RUNTIME__?.active===true}};
    // Serial durable acknowledgement; retry failed positive evidence without changing its ID.
    const positive=Array.isArray(payload.notices)&&payload.notices.length>0,storageKey=OUTBOX+msg.report.reportId,measure=payload.method==="watchdog",enqueuedAt=measure?win.performance.now():0;
    if(!positive&&payload.status!=="DISPATCH"&&queued>1){sendFailures++;return Promise.resolve({ok:false,coalesced:true});}
    const staged=positive?chrome.storage.local.set({[storageKey]:{report:msg.report,url:win.location.origin+win.location.pathname}}).catch(()=>{sendFailures++;}):Promise.resolve();
    const deliver=async()=>{const started=measure?win.performance.now():0;const measured=r=>measure?{...r,probeQueueMs:Math.max(0,started-enqueuedAt),probeDeliveryMs:Math.max(0,win.performance.now()-started)}:r;await staged;for(let i=0;i<3;i++){try{const r=await chrome.runtime.sendMessage(msg);if(r?.ok){lastSend=Date.now();if(positive)await chrome.storage.local.remove(storageKey).catch(()=>{});return measured(r);}throw Error("not-acknowledged");}catch(_){sendFailures++;if(i<2)await new Promise(r=>win.setTimeout(r,250*(i+1)));}}return measured({ok:false});};
    queued++;const result=flight.then(deliver,deliver);flight=result.finally(()=>{queued--;});return result;
  }
  async function run(method,roots,force=false){
    if(!marker.active||!enabled||!screen(win.location.href))return Promise.resolve({ok:false});
    const measure=method==="watchdog",scanStarted=measure?win.performance.now():0,sharedScan=!!fullFlight;
    let out;if(roots?.length){out=scan(doc,win,roots);}else{if(!fullFlight){const start=Date.now();pollGapMs=lastPoll?Math.max(0,start-lastPoll):0;lastPoll=start;fullFlight=scanDocument(doc,win).finally(()=>{fullFlight=null;});}out=await fullFlight;}
    const at=Date.now(),scanWait=measure?Math.max(0,win.performance.now()-scanStarted):null;
    if(roots?.length&&out.scanComplete&&!out.notices.length&&!out.unresolved&&!out.scanError)return Promise.resolve({ok:true,partial:true});

    const status=out.scanError||!out.scanComplete||out.unresolved||pollGapMs>8000?"INDETERMINATE":out.notices.length?"NOTICE_VISIBLE":"OBSERVED_NO_NOTICE";
    const key=JSON.stringify([status,out.notices.map(x=>x.stampText+"|"+(x.nativeId||"")).sort(),out.unresolved]);
    if(force||key!==lastState||at-lastReport>=30000){
      const chunks=[];for(let i=0;i<out.notices.length;i+=20)chunks.push(out.notices.slice(i,i+20));if(!chunks.length)chunks.push([]);
      const reportStarted=measure?win.performance.now():0;
      const replies=await Promise.all(chunks.map(notices=>send({...out,notices,method,status,scanScope:roots?.length?"MUTATION":"DOCUMENT"})));
      const ok=replies.every(r=>r?.ok);if(ok){lastState=key;lastReport=at;}
      if(measure){const max=k=>{const a=replies.map(r=>r?.[k]).filter(Number.isFinite);return a.length?Math.max(...a):null;};return {ok,status,probeTiming:{probeScanWaitMs:scanWait,probeReportedScanMs:out.scanDurationMs,probeSharedScan:sharedScan,probeReportWaitMs:Math.max(0,win.performance.now()-reportStarted),probeReportCount:replies.length,probeReportCoalesced:replies.filter(r=>r?.coalesced===true).length,probeQueueMaxMs:max("probeQueueMs"),probeDeliveryMaxMs:max("probeDeliveryMs")}};}
      return {ok,status};
    }
    return {ok:true,status};
  }
  function arm(){
    if(observer||!marker.active)return;
    const target=doc.documentElement;if(!target){win.setTimeout(arm,100);return;}
    observer=new win.MutationObserver(rows=>{
      for(const row of rows){if(row.type==="characterData")pending.push(row.target);else{for(const n of row.addedNodes||[])pending.push(n);if(row.type==="attributes")pending.push(row.target);}}
      if(!pending.length)return;
      // Inspect changed nodes immediately, before a transient toast can disappear in a debounce.
      const roots=pending.splice(0);run("mutation",roots).catch(()=>{});
      if(!timer)timer=win.setTimeout(()=>{timer=null;run("poll",null).catch(()=>{});},100);
    });
    observer.observe(target,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:["class","style","hidden","aria-hidden","role","aria-live"]});
    interval=pollScheduler(win,()=>run("poll"),2000);
    run("startup",null,true).catch(()=>{});
  }
  chrome.runtime.onMessage.addListener((message,sender,reply)=>{
    if(message?.type!=="SI_MC_PROBE_V1"||sender.id!==chrome.runtime.id)return false;
    if(!enabled||!marker.active){reply({ok:false,reason:"observer-disabled"});return false;}
    const started=win.performance.now();run("watchdog",null,true).then(r=>reply({ok:!!r?.ok,status:r?.status||"INDETERMINATE",pageId:marker.pageId,lastReportAt:lastReport,lastAckAt:lastSend,revision:REV,probeHandlerMs:Math.max(0,win.performance.now()-started),...r?.probeTiming}),()=>reply({ok:false,reason:"observer-error"}));return true;
  });
  chrome.storage.local.get(["effectifConfig"]).then(r=>{enabled=r.effectifConfig?.observationEnabled!==false;if(enabled)arm();}).catch(()=>{});
  chrome.storage.onChanged.addListener((c,a)=>{if(a!=="local"||!c.effectifConfig)return;enabled=c.effectifConfig.newValue?.observationEnabled!==false;if(enabled)arm();else{observer?.disconnect();observer=null;interval?.stop();interval=null;}});
  doc.addEventListener("visibilitychange",()=>run("visibility",null,true).catch(()=>{}));
  doc.addEventListener("resume",()=>run("visibility",null,true).catch(()=>{}));
  win.addEventListener("pageshow",()=>{marker.active=true;arm();});
  win.addEventListener("pagehide",()=>{marker.active=false;observer?.disconnect();observer=null;interval?.stop();interval=null;});
  doc.addEventListener("click",event=>{
    try{
      const b=event.target?.closest?.("button,[role=button]");if(!b||!/^Connect$/i.test((b.getAttribute("aria-label")||b.textContent||"").trim())||!b.closest('[role="dialog"]'))return;
      if(!enabled||!marker.active||!/(?:is\s+requesting\s+interpretation|requesting\s+interpretation)/i.test(b.closest('[role="dialog"]').innerText||""))return;
      const lease=win.__SIGNAL_INTERPRETER_ANSWER_LEASE__,trusted=event.isTrusted===true,fresh=!trusted&&lease?.clickAt&&Math.abs(Date.now()-Date.parse(lease.clickAt))<5000,attemptId=fresh?id(lease?.attemptId):null,flowId=fresh?id(lease?.flowId):null,dispatchMonotonicMs=win.performance.now(),dispatchAt=now(),documentTimeOriginMs=win.performance.timeOrigin;
      if(fresh&&attemptId&&flowId)lease.obsDispatch={attemptId,flowId,dispatchMonotonicMs,trusted};
      win.setTimeout(()=>send({method:"mutation",status:"DISPATCH",scanScope:"DISPATCH",dispatch:{attemptId,flowId,dispatchMonotonicMs,dispatchAt,trusted,documentTimeOriginMs}}).catch(()=>{}),0);
    }catch(_){}
  },{capture:true,passive:true});
}

/* Metadata only. No headers, bodies, URL strings, socket messages or extra network I/O. */
function createNetworkTrace({clock=()=>Date.now(),mono=()=>performance.now(),origin=()=>performance.timeOrigin,uuid=()=>crypto.randomUUID(),limit=96}={}){
  const pending=new Map(),endpoints=new Map(),rows=[];let dropped=0,evicted=0,unmatched=0,repeated=0,opened=clock();
  const epoch=()=>Number.isFinite(origin())?origin():null;
  const validUuid=v=>typeof v==="string"&&/^(?:[a-f0-9]{32}|[a-f0-9-]{36})$/i.test(v)?v:null;
  function classify(d){
    const u=new URL(d.url);if(u.origin!==ORIGIN)return null;const p=u.pathname;
    return /\/ring\.mp3$/i.test(p)?"RING_ASSET":d.type==="websocket"?"WS_HANDSHAKE":/\/(?:api\/)?trpc(?:\/|$)/i.test(p)?"RPC_HTTP":d.type==="xmlhttprequest"?"XHR_FETCH":d.type==="main_frame"?"NAVIGATION":null;
  }
  function add(row){if(rows.length>=limit){dropped++;return;}rows.push(row);}
  function timing(d){return {browserEpochMs:Number.isFinite(d.timeStamp)?d.timeStamp:null,receivedEpochMs:clock(),workerMonoMs:mono(),workerOriginMs:epoch()};}
  function start(d){try{
    const kind=classify(d);if(!kind||!Number.isInteger(d.tabId)||d.tabId<0)return;
    const key=d.method+" "+new URL(d.url).pathname;
    let endpointRef=endpoints.get(key);
    if(!endpointRef){endpointRef=uuid();if(endpoints.size>=512)endpoints.delete(endpoints.keys().next().value);endpoints.set(key,endpointRef);}
    const previous=pending.get(d.requestId);if(previous)repeated++;
    const row={requestRef:previous?.requestRef||uuid(),requestSegment:previous?previous.requestSegment+1:0,endpointRef,kind,tabId:d.tabId,frameId:Number.isInteger(d.frameId)?d.frameId:null,documentRef:validUuid(d.documentId),requestMethod:["GET","POST","PUT","PATCH","DELETE","OPTIONS","HEAD"].includes(d.method)?d.method:"OTHER",phase:"START",...timing(d)};
    if(pending.size>=5000){pending.delete(pending.keys().next().value);evicted++;}
    pending.set(d.requestId,row);add(row);
  }catch(_) {dropped++;}}
  function finish(d,failed=false){try{
    const row=pending.get(d.requestId);
    if(!row){if(classify(d)&&Number.isInteger(d.tabId)&&d.tabId>=0)unmatched++;return;}
    pending.delete(d.requestId);
    add({...row,phase:failed?"ERROR":"END",...timing(d),statusCode:Number.isInteger(d.statusCode)?d.statusCode:null,
      durationBrowserMs:Number.isFinite(d.timeStamp)&&Number.isFinite(row.browserEpochMs)&&d.timeStamp>=row.browserEpochMs?d.timeStamp-row.browserEpochMs:null});
  }catch(_){dropped++;}}
  function take(){const at=clock(),out={networkTrace:rows.splice(0),networkTraceDropped:dropped,networkTraceEvicted:evicted,networkTraceUnmatched:unmatched,networkTraceRepeated:repeated,networkTracePending:pending.size,networkTraceStartEpochMs:opened,networkTraceEndEpochMs:at,networkTraceWorkerOriginMs:epoch()};dropped=evicted=unmatched=repeated=0;opened=at;return out;}
  return {start,finish,take,hasData:()=>rows.length>0||dropped>0||evicted>0||unmatched>0};
}

function reportFreshness(observedAt,at){const ts=Date.parse(observedAt),age=at-ts;return {sourceEpochMs:Number.isFinite(ts)?ts:null,sourceAgeMs:Number.isFinite(age)&&age>=0?age:null,fresh:Number.isFinite(age)&&age>=0&&age<=8000};}
function createMonitor({chrome,append,mutate,readiness,installObserver,callSafe,readWindow,readEvent,archive,topology,topologyBegin}){
  let queue=Promise.resolve(),probeBusy=false,archiveBusy=false,probeStartedAt=null,probeCompletedAt=null,probeLastResult=null,probeSkipped=0,probeFailures=0;
  function metaSnapshot(){const at=Date.now();return {probeBusy,probeAgeMs:probeStartedAt===null?null:at>=probeStartedAt?at-probeStartedAt:null,probeLastCompletionAgeMs:probeCompletedAt===null?null:at>=probeCompletedAt?at-probeCompletedAt:null,probeSkipped,probeFailures,probeLastResult};}
  const serial=fn=>{const p=queue.then(fn,fn);queue=p.catch(()=>{});return p;};
  async function read(){const v=await chrome.storage.local.get([KEY,"effectifState"]);if(v[KEY]){if(v[KEY].schema!==1||!v[KEY].notices||!v[KEY].coverage||!v[KEY].reports)throw Error("invalid-missed-journal");return v[KEY];}if(v.effectifState?.missedOfficialSchema===1&&Number(v.effectifState.missedCalls)>0)throw Error("missing-missed-journal");return {schema:1,notices:{},coverage:{},reports:{},lastProbeAt:0};}
  async function save(s){await chrome.storage.local.set({[KEY]:s});}
  function event(action,payload,level="info",context={}){
    return new Promise((resolve,reject)=>{append({action,payload,level,source:"background",timestamp:now(),...context},e=>e&&Number.isSafeInteger(e.sequence)?resolve(e):reject(Error("event-not-durable")));});
  }
  function boundedReasons(arr){return Array.isArray(arr)?arr.filter(x=>typeof x==="string"&&/^[A-Z][A-Z0-9_]{2,70}$/.test(x)).slice(0,20):[];}
  function safeScope(sender,r){
    if(sender.id!==chrome.runtime.id||!sender.tab||sender.frameId!==0||!Number.isSafeInteger(sender.tab.id)||screen(sender.url||sender.tab.url)!==r.screen||!["mc-1","mc-2","mc-3",REV].includes(r.revision)||!id(r.pageId)||!id(r.reportId)||!finiteDate(r.observedAt)||!ALLOWED_SCREENS.has(r.screen)||!methods.has(r.method))throw Error("untrusted-observer-report");
    // Profile account is scoped using the portal path, never the raw identity in a remote record.
    const u=new URL(sender.url||sender.tab.url),account=u.pathname.match(/^\/profile\/([^/]+)/i)?.[1]||"unknown";
    return {tabId:sender.tab.id,account,documentRef:typeof sender.documentId==="string"&&/^(?:[a-f0-9]{32}|[a-f0-9-]{36})$/i.test(sender.documentId)?sender.documentId:null};
  }
  function migrate(state){
    if(state.missedOfficialSchema===1)return;
    state.missedLegacy={count:Number(state.missedCalls)||0,daily:state.dailyMissedCalls||{},records:Array.isArray(state.missedCallRecords)?state.missedCallRecords:[]};
    state.missedCalls=0;state.dailyMissedCalls={};state.missedCallRecords=[];state.missedOfficialSchema=1;
  }
  async function reconcile(s){
    const records=Object.values(s.notices).filter(x=>x.confirmed);
    const days={};for(const r of records)if(r.day)days[r.day]=(days[r.day]||0)+1;
    const before=(await chrome.storage.local.get(["effectifState"])).effectifState||{};
    if(before.missedOfficialSchema===1&&before.missedCalls===records.length&&JSON.stringify(before.dailyMissedCalls||{})===JSON.stringify(days))return;
    const result=await mutate(st=>{migrate(st);st.missedCalls=records.length;st.dailyMissedCalls=days;st.missedCallRecords=records.slice(-1000).map(r=>({id:r.incidentId,status:"missed",official:true,platformStamp:r.stampText,platformDay:r.day,detectedAt:r.firstObservedAt,classifiedAt:r.firstObservedAt}));st.missedOfficialUndated=records.filter(r=>!r.day).length;},"missed-official-reconcile");
    if(result?.missedOfficialSchema!==1||result.missedCalls!==records.length)throw Error("official-counter-not-committed");
  }
  function sameNotice(a,b){return a.stampText===b.stampText&&(a.account===b.account||a.account==="unknown"||b.account==="unknown")&&(!a.nativeId||!b.nativeId||a.nativeId===b.nativeId);}

  function cutFor(r,notice){
    let cut=Date.parse(r.observedAt),basis="OBSERVED_AT";
    if(notice?.day&&notice.zone!=="UNSPECIFIED"){
      const v=Date.parse(notice.stampText.replace(" ","T").replace(" ",""));if(Number.isFinite(v)){cut=v;basis="PLATFORM_TIMESTAMP";}
    }
    return {cut,basis};
  }
  async function evidenceWindow(start,end,ring){
    let durable=null;
    if(readWindow){try{durable=await readWindow(start,end);}catch(_){}}
    const within=e=>e&&Number.isSafeInteger(e.sequence)&&e.sequence>0&&Number.isFinite(Date.parse(e.timestamp))&&e.timestamp>=start&&e.timestamp<=end;
    const rows=new Map();
    for(const e of (durable?.events||[]).filter(within))rows.set(e.sequence,e);
    for(const e of (ring||[]).filter(within))if(!rows.has(e.sequence))rows.set(e.sequence,e);
    const events=[...rows.values()].sort((a,b)=>a.sequence-b.sequence);
    const boundaries=[durable?.before,durable?.after].filter(e=>e&&Number.isSafeInteger(e.sequence));
    const span=[...new Map([...events,...boundaries].map(e=>[e.sequence,e])).values()].sort((a,b)=>a.sequence-b.sequence);
    const gapCount=span.reduce((n,e,i)=>i?n+Math.max(0,e.sequence-span[i-1].sequence-1):n,0);
    const complete=!!durable&&!durable.overflow&&!!durable.before&&!!durable.after&&events.length>0&&gapCount===0&&Date.now()>=Date.parse(end)+10000;
    return {events,span,meta:{startAt:start,endAt:end,dbReadOk:!!durable,overflow:durable?.overflow===true,beforeSequence:durable?.before?.sequence||null,afterSequence:durable?.after?.sequence||null,firstSequence:events[0]?.sequence||null,lastSequence:events.at(-1)?.sequence||null,eventCount:events.length,gapCount,complete}};
  }

  async function contextFor(r,tabId,notice=null,after=false){
    const st=await chrome.storage.local.get(["effectifEvents","effectifTelemetryHealth","signalObservationSyncState","signalPresenceGuard","effectifConfig"]);
    const ring=Array.isArray(st.effectifEvents)?st.effectifEvents:[],{cut,basis}=cutFor(r,notice);
    const window=await evidenceWindow(new Date(cut-120000).toISOString(),new Date(cut+(after?45000:10000)).toISOString(),ring),relevant=window.events;
    const nearby=relevant.filter(e=>STAGE.test(e.action||"")&&(e.tabId===tabId||e.payload?.tabId===tabId||e.context?.sourceTabId===tabId));
    const ids=[...new Set(nearby.map(e=>e.payload?.attemptId).filter(id))];
    // A temporal match is only a candidate, never confirmation of a causal relationship.
    const h=st.effectifTelemetryHealth||{},sync=st.signalObservationSyncState||{},pr=st.signalPresenceGuard||{},rd=readiness?.(tabId)||{};
    return {contextFirstSequence:relevant[0]?.sequence||null,contextLastSequence:relevant.at(-1)?.sequence||null,contextEvents:relevant.length,associationTimeBasis:basis,contextWindowStartAt:new Date(cut-120000).toISOString(),contextWindowEndAt:new Date(cut+(after?45000:10000)).toISOString(),contextWindowComplete:window.meta.complete,attemptCandidates:ids.length,attemptId:ids.length===1?ids[0]:null,association:ids.length===1?"TEMPORAL_CANDIDATE":ids.length?"AMBIGUOUS":"NONE",dbErrors:clamp(h.dbErrors,1e12),ackedSequence:clamp(sync.ackedSequence,1e12),pendingCount:clamp(sync.pendingCount,1e12),presenceArmed:pr.armed===true,configEnabled:st.effectifConfig?.autoAnswerEnabled===true,ready:rd.ready===true,blockedReasons:boundedReasons(rd.blockedReasons)};
  }
  async function deliverPending(s,post=false){
    const ring=(await chrome.storage.local.get(["effectifEvents"])).effectifEvents||[];
    for(const r of Object.values(s.notices)){
      if(!r.confirmed||r.eventSequence)continue;
      const found=ring.find(e=>e.action==="MISSED_CALL_OFFICIAL_OBSERVED"&&e.payload?.incidentId===r.incidentId);
      const e=found||await event("MISSED_CALL_OFFICIAL_OBSERVED",r.payload,"warn",{tabId:r.tabId});
      r.eventSequence=e.sequence;await save(s);
    }
    if(post){for(const r of Object.values(s.notices)){if(!r.eventSequence||r.postContextSequence||Date.now()-Math.max(Date.parse(r.firstObservedAt),cutFor({observedAt:r.firstObservedAt},r).cut)<55000)continue;const previous=ring.find(e=>e.action==="MC_INCIDENT_CONTEXT"&&e.payload?.incidentId===r.incidentId);const ctx=await contextFor({observedAt:r.firstObservedAt},r.tabId,r,true);const e=previous||await event("MC_INCIDENT_CONTEXT",{incidentId:r.incidentId,official:true,screen:r.payload.screen,observedAt:r.firstObservedAt,...ctx},"info",{tabId:r.tabId});r.postContextSequence=e.sequence;await save(s);}}
    for(const r of Object.values(s.notices)){if(!r.archiveReceipt?.verified||r.archiveEventSequence)continue;const receipt=r.archiveReceipt,found=ring.find(e=>e.action==="MC_INCIDENT_ARCHIVE_VERIFIED"&&e.payload?.incidentId===r.incidentId);const e=found||await event("MC_INCIDENT_ARCHIVE_VERIFIED",{incidentId:r.incidentId,official:true,manifestId:receipt.fileId,manifestSha256:receipt.sha256,archiveStatus:receipt.archiveStatus,contextRecordCount:receipt.contextRecordCount,contextPartCount:receipt.contextPartCount,indeterminateEvents:receipt.indeterminateEvents,observerRevision:REV},"info",{tabId:r.tabId});r.archiveEventSequence=e.sequence;await save(s);}
    await save(s);await reconcile(s);
  }
  async function receive(r,sender){
    const receivedAt=Date.now();
    return serial(async()=>{
      const scope=safeScope(sender,r),s=await read(),old=s.coverage[scope.tabId],time=Date.now();
      if(s.reports[r.reportId])return {ok:true,duplicate:true};
      if(r.status==="DISPATCH"){
        const x=r.dispatch||{};if(!finiteDate(x.dispatchAt)||clamp(x.dispatchMonotonicMs,1e10)===null)throw Error("invalid-dispatch");
        await event("MC_CONNECT_DISPATCH_OBSERVED",{attemptId:id(x.attemptId),flowId:id(x.flowId),pageId:r.pageId,dispatchAt:x.dispatchAt,dispatchMonotonicMs:x.dispatchMonotonicMs,documentTimeOriginMs:clamp(x.documentTimeOriginMs,1e14),trusted:x.trusted===true,screen:r.screen,observerRevision:REV},"info",{tabId:scope.tabId});
      }else{
        const values=Array.isArray(r.notices)?r.notices.slice(0,20).map(validNotice):[];
        const invalid=values.some(n=>!n||!n.surface),unresolved=(clamp(r.unresolved,1e6)||0)+(invalid?1:0);
        const v=values.filter(n=>n?.surface);
        const freshness=reportFreshness(r.observedAt,time);
        const status=!freshness.fresh||r.revision!==REV||r.scanComplete!==true||r.scanError===true||unresolved||r.status==="INDETERMINATE"||r.pollGapMs>8000||r.mainRuntimeActive!==true||r.mutationActive!==true||r.pollActive!==true?"INDETERMINATE":v.length?"NOTICE_VISIBLE":"OBSERVED_NO_NOTICE";
        const detail={screen:r.screen,observerRevision:r.revision,pageId:r.pageId,method:r.method,scanScope:r.scanScope==="DOCUMENT"?"DOCUMENT":"MUTATION",observerState:status,scanComplete:r.scanComplete===true,mutationActive:r.mutationActive===true,pollActive:r.pollActive===true,mainRuntimeActive:r.mainRuntimeActive===true,scanError:r.scanError===true,online:r.online===true,visibility:r.visibility==="visible"?"visible":"hidden",scanDurationMs:clamp(r.scanDurationMs,10000),scanned:clamp(r.scanned,1e6),pollGapMs:clamp(r.pollGapMs,1e10),sendFailures:clamp(r.sendFailures,1e9),unresolvedNotices:unresolved,noticeCount:v.length,observedAt:r.observedAt};
        detail.sourceAgeMs=freshness.sourceAgeMs;detail.reportFresh=freshness.fresh;detail.reportQueueMs=Math.max(0,time-receivedAt);
        if(old&&old.pageId===r.pageId&&time-old.at>45000)detail.coverageGapMs=time-old.at;
        const blindSince=status==="INDETERMINATE"?(old?.blindSince||time):old?.blindSince||0;if(blindSince)detail.blindMs=Math.max(0,time-blindSince);
        const rd=readiness?.(scope.tabId)||{};detail.readinessAgeMs=Number.isFinite(rd.at)?Math.max(0,time-rd.at):null;detail.readinessFresh=detail.readinessAgeMs!==null&&detail.readinessAgeMs<=10000;
        const healthChanged=!old||old.status!==status||old.pageId!==r.pageId||old.screen!==r.screen||old.mainRuntimeActive!==detail.mainRuntimeActive||detail.coverageGapMs;
        if(!r.recoveredFromOutbox&&(healthChanged||time-(old?.reportedAt||0)>=30000)){
          await event("MC_OBSERVER_HEALTH",detail,status==="INDETERMINATE"?"warn":"info",{tabId:scope.tabId});detail.reportedAt=time;
        }else detail.reportedAt=old?.reportedAt||0;
        if(!r.recoveredFromOutbox&&(r.scanScope==="DOCUMENT"||status==="INDETERMINATE"))s.coverage[scope.tabId]={pageId:r.pageId,documentRef:scope.documentRef,status,screen:r.screen,at:freshness.sourceEpochMs??0,receivedAt,revision:r.revision,reportedAt:detail.reportedAt,mainRuntimeActive:detail.mainRuntimeActive,blindSince:status==="INDETERMINATE"?blindSince:0};
        // Exact duplicate timestamp without a stable native ID is inherently ambiguous.
        const groups=new Map();for(const n of v){const k=n.stampText+"|"+(n.nativeId||"");groups.set(k,(groups.get(k)||0)+1);}
        for(const n of v){
          let existing=Object.values(s.notices).find(x=>sameNotice(x,{...n,account:scope.account}));
          if(existing){if(!existing.screens)existing.screens=[existing.payload.screen];if(!existing.screens.includes(r.screen)){existing.screens.push(r.screen);await event("MC_NOTICE_CORROBORATED",{incidentId:existing.incidentId,screen:r.screen,method:r.method,official:true,observedAt:r.observedAt},"info",{tabId:scope.tabId});}if(groups.get(n.stampText+"|"+(n.nativeId||""))>1&&!existing.ambiguous){existing.ambiguous=true;await event("MC_NOTICE_IDENTITY_AMBIGUOUS",{incidentId:existing.incidentId,screen:r.screen,noticeCount:groups.get(n.stampText+"|"+(n.nativeId||""))},"warn",{tabId:scope.tabId});}continue;}
          const incidentId=crypto.randomUUID(),ctx=await contextFor(r,scope.tabId,n);
          const noticeDedupKey=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode("si-missed-notice/v1|"+scope.account+"|"+n.stampText+"|"+(n.nativeId||""))))).map(x=>x.toString(16).padStart(2,"0")).join("");
          const payload={incidentId,noticeDedupKey,dedupQuality:scope.account==="unknown"?"UNSCOPED":n.nativeId?"NATIVE_ID":"TIMESTAMP_ONLY",official:true,platformStamp:n.stampText,platformDay:n.day,noticeDateOrder:n.order,noticePrecision:n.precision,noticeZone:n.zone,screen:r.screen,noticeSurface:n.surface,method:r.method,observedAt:r.observedAt,observerRevision:REV,pageId:r.pageId,nativeIdentityAvailable:!!n.nativeId,recoveredFromOutbox:r.recoveredFromOutbox===true,...ctx};
          existing={...n,account:scope.account,incidentId,tabId:scope.tabId,confirmed:true,screens:[r.screen],firstObservedAt:r.observedAt,payload,eventSequence:null};
          s.notices[incidentId]=existing;await save(s);
        }
        await deliverPending(s);
      }
      s.reports[r.reportId]=time;const ids=Object.keys(s.reports).sort((a,b)=>s.reports[a]-s.reports[b]);for(const k of ids.slice(0,Math.max(0,ids.length-512)))delete s.reports[k];
      await save(s);return {ok:true};
    });
  }
  async function drainOutbox(){
    if(typeof chrome.storage.local.getKeys!=="function")return;
    const keys=(await chrome.storage.local.getKeys()).filter(k=>k.startsWith(OUTBOX)).slice(0,100);
    if(!keys.length)return;
    const values=await chrome.storage.local.get(keys);
    for(const k of keys){const v=values[k];if(!v?.report||!screen(v.url)||!Array.isArray(v.report.notices)||!v.report.notices.length)continue;try{const r=await receive({...v.report,recoveredFromOutbox:true},{id:chrome.runtime.id,frameId:0,tab:{id:-1,url:v.url},url:v.url});if(r.ok)await chrome.storage.local.remove(k);}catch(_){/* retained for forensic recovery */}}
  }

  async function archivePending(incidentId,reason){
    if(!incidentId)return;await serial(async()=>{const s=await read(),n=s.notices[incidentId];if(!n||n.archiveReceipt)return;const time=Date.now();if(n.archiveReason!==reason||time-(n.archiveReportedAt||0)>=300000){await event("MC_INCIDENT_ARCHIVE_PENDING",{incidentId,official:true,archiveStatus:"PENDING",archiveReason:reason,observerRevision:REV},"warn",{tabId:n.tabId});n.archiveReason=reason;n.archiveReportedAt=time;await save(s);}});
  }
  async function archiveNext(){
    if(!archive||!readWindow||archiveBusy)return;
    archiveBusy=true;let incidentId=null;
    try{
      const r=await serial(async()=>{
        const s=await read(),time=Date.now();
        const rows=Object.values(s.notices).filter(n=>n.confirmed&&n.eventSequence&&!n.archiveReceipt&&time>=Date.parse(n.firstObservedAt)+55000&&time-(n.archiveAttemptAt||0)>=30000).sort((a,b)=>(a.archiveAttemptAt||0)-(b.archiveAttemptAt||0));
        const n=rows[0];if(!n)return null;
        n.archiveAttemptAt=time;await save(s);return n;
      });
      if(!r)return;incidentId=r.incidentId;
      const local=await chrome.storage.local.get(["effectifEvents","signalObservationSyncState"]),ring=local.effectifEvents||[],streamId=local.signalObservationSyncState?.streamId;
      const observed=Date.parse(r.firstObservedAt),cut=cutFor({observedAt:r.firstObservedAt},r).cut;
      const starts=[{cut:observed,basis:"OBSERVED_AT"}];
      if(cut!==observed)starts.push({cut,basis:"PLATFORM_TIMESTAMP"});
      if(starts.some(w=>Date.now()<w.cut+55000)){await archivePending(incidentId,"WINDOW_NOT_MATURE");return;}
      const results=await Promise.all(starts.map(async w=>({basis:w.basis,...await evidenceWindow(new Date(w.cut-120000).toISOString(),new Date(w.cut+45000).toISOString(),ring)})));
      // Retry DB read failures instead of sealing a misleading partial snapshot.
      if(results.some(w=>!w.meta.dbReadOk)){await archivePending(incidentId,"DB_UNAVAILABLE");return;}
      const rows=new Map();for(const w of results)for(const e of w.span)rows.set(e.sequence,e);
      if(!rows.has(r.eventSequence)){const e=readEvent?await readEvent(r.eventSequence):null;if(e)rows.set(e.sequence,e);else{const cached=ring.find(e=>e.sequence===r.eventSequence);if(cached)rows.set(cached.sequence,cached);}}
      const official=rows.get(r.eventSequence);
      const input={incidentId:r.incidentId,streamId,observedAt:r.firstObservedAt,notice:r.payload,officialSequence:r.eventSequence,officialSequencePresent:official?.action==="MISSED_CALL_OFFICIAL_OBSERVED"&&official.payload?.incidentId===r.incidentId,windows:results.map(w=>({basis:w.basis,...w.meta})),events:[...rows.values()]};
      const receipt=await archive(input);
      if(receipt?.verified===true&&receipt.ok===true&&/^[a-f0-9]{64}$/.test(receipt.sha256||"")){
        await serial(async()=>{const s=await read(),n=s.notices[r.incidentId];if(!n)return;n.archiveReceipt=receipt;await save(s);await deliverPending(s);});
      }else{await archivePending(incidentId,"DRIVE_PENDING");}
    }catch(_){try{await archivePending(incidentId,"ARCHIVE_RETRY");}catch(_){} }
    finally{archiveBusy=false;}
  }


  const protectedKey="siMCGuardedTabsV1";let guardQueue=Promise.resolve(),guardInstalled=false;
  async function guardTab(tabId,tab,enabled=true){
    if(!chrome.storage.session||!chrome.tabs.update||!chrome.tabs.get)return;
    const run=async()=>{
      let current;try{current=await chrome.tabs.get(tabId);}catch(_){return;}
      if(!current||current.id!==tabId)return;
      const data=(await chrome.storage.session.get([protectedKey]))[protectedKey]||{};
      const eligible=enabled&&!!screen(current.url);
      if(eligible&&current.autoDiscardable===true){
        data[tabId]=true;await chrome.storage.session.set({[protectedKey]:data});
        try{await chrome.tabs.update(tabId,{autoDiscardable:false});}catch(_){}
      }else if(!eligible&&data[tabId]){
        if(current.autoDiscardable===false)await chrome.tabs.update(tabId,{autoDiscardable:true});
        delete data[tabId];await chrome.storage.session.set({[protectedKey]:data});
      }
    };
    const result=guardQueue.then(run,run);guardQueue=result.catch(()=>{});return result;
  }
  async function lifecycleChange(tabId,change,tab){
    if(!screen(tab?.url))return;
    if(!("frozen" in change||"discarded" in change||"status" in change))return;
    const blocked=tab.frozen===true||tab.discarded===true||change.status==="loading";
    const state=tab.discarded===true?"DISCARDED":tab.frozen===true?"FROZEN":change.status==="loading"?"LOADING":"RESUMED";
    await serial(async()=>{const s=await read(),time=Date.now(),old=s.coverage[tabId];s.coverage[tabId]={...old,screen:screen(tab.url),status:"INDETERMINATE",blindSince:old?.blindSince||time,reportedAt:time};
      await save(s);await event("MC_TAB_LIFECYCLE",{observerRevision:REV,screen:screen(tab.url),tabLifecycle:state,observerState:"INDETERMINATE",frozen:tab.frozen===true,discarded:tab.discarded===true,autoDiscardable:tab.autoDiscardable===true,observedAt:now()},blocked?"warn":"info",{tabId});
    });
  }
  function installGuard(){
    if(guardInstalled)return;guardInstalled=true;
    const enabled=async()=>((await chrome.storage.local.get(["effectifConfig"])).effectifConfig?.observationEnabled!==false);
    if(chrome.tabs.onUpdated)chrome.tabs.onUpdated.addListener((tabId,change,tab)=>{
      if("url" in change||"autoDiscardable" in change||"status" in change)enabled().then(ok=>guardTab(tabId,tab,ok)).catch(()=>{});
      lifecycleChange(tabId,change,tab).catch(()=>{});
    });
    if(chrome.tabs.onRemoved)chrome.tabs.onRemoved.addListener(tabId=>{if(!chrome.storage.session)return;const run=async()=>{const data=(await chrome.storage.session.get([protectedKey]))[protectedKey]||{};if(data[tabId]){delete data[tabId];await chrome.storage.session.set({[protectedKey]:data});}};const p=guardQueue.then(run,run);guardQueue=p.catch(()=>{});});
    if(chrome.storage.onChanged)chrome.storage.onChanged.addListener((changes,area)=>{if(area!=="local"||!changes.effectifConfig)return;const ok=changes.effectifConfig.newValue?.observationEnabled!==false;chrome.tabs.query({}).then(tabs=>Promise.all(tabs.filter(t=>screen(t.url)||!ok).map(t=>guardTab(t.id,t,ok)))).catch(()=>{});});
  }

  async function probe(){
    if(probeBusy){probeSkipped++;return;}probeBusy=true;probeStartedAt=Date.now();
    try{
      await drainOutbox();
      let topologyTicket;try{if(typeof topologyBegin==="function")topologyTicket=topologyBegin();}catch(_){}
      const tabs=await chrome.tabs.query({url:[ORIGIN+"/*"]}),eligible=tabs.filter(t=>screen(t.url));
      try{if(typeof topology==="function")topology(tabs,topologyTicket);}catch(_){}
      const config=(await chrome.storage.local.get(["effectifConfig"])).effectifConfig||{};
      await Promise.all(eligible.map(t=>guardTab(t.id,t,config.observationEnabled!==false).catch(()=>{})));
      const safe=callSafe?await callSafe(tabs):false;
      const outcomes=await Promise.all(eligible.slice(0,20).map(async t=>{
        try{
          if(t.discarded===true||t.frozen===true)return {tabId:t.id,screen:screen(t.url),ok:false,status:"INDETERMINATE",pageId:null};
          const clock=()=>typeof performance!=="undefined"&&typeof performance.now==="function"?performance.now():Date.now();let rtt=null;
          const ping=async()=>{let timer;const start=clock();try{return await Promise.race([chrome.tabs.sendMessage(t.id,{type:"SI_MC_PROBE_V1"},{frameId:0}),new Promise(r=>{timer=setTimeout(()=>r(null),3500);})]);}catch(_){return null;}finally{clearTimeout(timer);rtt=Math.max(0,clock()-start);}};
          let answer=await ping();
          if(!answer&&safe&&installObserver&&screen(t.url)!=="CALL"){await installObserver(t.id);answer=await ping();}
          const handler=clamp(answer?.probeHandlerMs,1e6),probeTiming={};
          for(const k of ["probeScanWaitMs","probeReportedScanMs","probeReportWaitMs","probeReportCount","probeReportCoalesced","probeQueueMaxMs","probeDeliveryMaxMs"]){const n=clamp(answer?.[k],1e6);if(n!==null)probeTiming[k]=n;}
          if(typeof answer?.probeSharedScan==="boolean")probeTiming.probeSharedScan=answer.probeSharedScan;
          if(handler!==null&&Number.isFinite(probeTiming.probeScanWaitMs)&&Number.isFinite(probeTiming.probeReportWaitMs)&&handler>=probeTiming.probeScanWaitMs+probeTiming.probeReportWaitMs)probeTiming.probeHandlerResidualMs=handler-probeTiming.probeScanWaitMs-probeTiming.probeReportWaitMs;
          return {probeTiming,tabId:t.id,screen:screen(t.url),ok:answer?.ok===true&&answer.revision===REV,status:answer?.status||"INDETERMINATE",pageId:answer?.pageId||null,probeRoundtripMs:rtt,probeHandlerMs:handler,probeOutsideHandlerMs:handler!==null&&rtt>=handler?rtt-handler:null};
        }catch(_){return {tabId:t.id,screen:screen(t.url),ok:false};}
      }));
      await serial(async()=>{
        const s=await read(),at=Date.now(),gap=s.lastProbeAt?at-s.lastProbeAt:0;
        const live=new Set(eligible.map(t=>String(t.id)));for(const k of Object.keys(s.coverage))if(!live.has(k))delete s.coverage[k];
        const covered=x=>{const row=s.coverage[x.tabId];return x.ok&&["OBSERVED_NO_NOTICE","NOTICE_VISIBLE"].includes(x.status)&&["OBSERVED_NO_NOTICE","NOTICE_VISIBLE"].includes(row?.status)&&row?.pageId===x.pageId&&row?.revision===REV&&Number.isFinite(row.at)&&at>=row.at&&at-row.at<=8000;};
        const responsive=outcomes.filter(x=>x.ok).length,good=outcomes.filter(covered).length,bad=eligible.length-good;
        probeLastResult={at,eligible:eligible.length,covered:good,responsive,lagMs:Math.max(0,gap-30000),tabs:outcomes.map(x=>({tabId:x.tabId,covered:covered(x),responsive:x.ok===true,documentRef:s.coverage[x.tabId]?.documentRef||null,sourceAt:s.coverage[x.tabId]?.at??null,probeRoundtripMs:x.probeRoundtripMs??null,probeHandlerMs:x.probeHandlerMs??null,probeOutsideHandlerMs:x.probeOutsideHandlerMs??null,probeTiming:x.probeTiming||{}}))};
        await event("MC_WATCHDOG_COVERAGE",{observerRevision:REV,observerState:eligible.length&&bad===0&&gap<=90000?"PROBE_RESPONSIVE":"INDETERMINATE",tabCount:eligible.length,responsiveTabs:responsive,coveredTabs:good,uncoveredTabs:bad,coverageGapMs:Math.max(0,gap-30000),probeErrors:eligible.length-responsive,observedAt:now()},!eligible.length||bad||gap>90000?"warn":"info");
        for(const x of outcomes.filter(x=>!x.ok)){const old=s.coverage[x.tabId],since=old?.blindSince||old?.failedSinceAt||at;await event("MC_OBSERVER_HEALTH",{observerRevision:REV,screen:x.screen,observerState:"INDETERMINATE",method:"watchdog",coverageGapMs:old?.at?Math.max(0,at-old.at):Math.max(0,at-since),observedAt:now()},"warn",{tabId:x.tabId});s.coverage[x.tabId]={...old,screen:x.screen,status:"INDETERMINATE",blindSince:since,failedSinceAt:since,reportedAt:at};}
        s.lastProbeAt=at;await deliverPending(s,true);await save(s);
      });
    }catch(_){probeFailures++;probeLastResult=null;try{await event("MC_WATCHDOG_ERROR",{observerState:"INDETERMINATE",observerRevision:REV},"warn");}catch(_){}}
    finally{probeBusy=false;probeCompletedAt=Date.now();probeStartedAt=null;archiveNext().catch(()=>{});}
  }

  async function observe(e){
    if(!TERMINAL.has(e.action))return;
    const attemptId=id(e.payload?.attemptId);if(!attemptId)return;
    return serial(async()=>{
      const s=await read();s.timelines=s.timelines||{};
      const key=String(e.sequence);if(s.timelines[key])return;
      let ring=(await chrome.storage.local.get(["effectifEvents"])).effectifEvents||[];
      if(readWindow&&Number.isFinite(Date.parse(e.timestamp))){const cut=Date.parse(e.timestamp),w=await evidenceWindow(new Date(cut-600000).toISOString(),new Date(cut+1000).toISOString(),ring);ring=[...new Map([...ring,...w.events].map(x=>[x.sequence,x])).values()].sort((a,b)=>a.sequence-b.sequence);}
      const events=ring.filter(x=>x.payload?.attemptId===attemptId&&STAGE.test(x.action||""));
      const find=a=>events.find(x=>x.action===a),last=a=>events.filter(x=>x.action===a).at(-1);
      const dialog=find("INCOMING_DIALOG_DETECTED"),auth=find("AUTO_ANSWER_AUTHORIZATION_REQUESTED"),eligible=last("AUTO_ANSWER_ELIGIBLE"),click=last("CONNECT_CLICKED"),dispatch=last("MC_CONNECT_DISPATCH_OBSERVED"),route=last("ANSWER_FLOW_ROUTE_CONFIRMED")||last("CALL_ROUTE_ENTERED");
      const mono=(x,y)=>{const a=x?.context,b=y?.context;if(!a||!b||a.documentTimeOriginMs!==b.documentTimeOriginMs||!Number.isFinite(a.documentTimeOriginMs)||!Number.isFinite(a.monotonicMs)||!Number.isFinite(b.monotonicMs))return null;return clamp(b.monotonicMs-a.monotonicMs,600000);};
      const wall=(a,b)=>clamp(Date.parse(b?.timestamp)-Date.parse(a?.timestamp),600000);
      const latency=(a,b)=>mono(a,b)??wall(a,b);
      const tab=dialog?.tabId??e.tabId??e.payload?.tabId;
      const rings=ring.filter(x=>x.action==="INCOMING_RING_SIGNAL"&&(x.payload?.tabId===tab||x.tabId===tab)&&wall(x,dialog)!==null&&wall(x,dialog)<=30000);
      const p={attemptId,flowId:id(e.payload?.flowId||click?.payload?.flowId),terminalAction:e.action,terminalSequence:e.sequence,screen:dialog?screen(dialog.url||""):null,attemptOutcome:/CONFIRMED|ANSWERED/.test(e.action)&&e.action!=="INCOMING_ATTEMPT_UNCONFIRMED"?"ANSWERED":"UNCONFIRMED",contextFirstSequence:events[0]?.sequence||e.sequence,contextLastSequence:e.sequence,contextEvents:events.length,ringCandidates:rings.length,ringToDialogMs:rings.length===1?wall(rings[0],dialog):null,dialogToAuthMs:latency(dialog,auth),authToEligibleMs:latency(auth,eligible),dialogToClickMs:latency(dialog,click),clickToRouteMs:latency(click,route),clickDispatchMs:clamp(click?.payload?.clickLatencyMs,600000),dispatchObserved:!!dispatch,dispatchTrusted:dispatch?.payload?.trusted===true,authorizationLatencyMs:clamp(click?.payload?.authorizationLatencyMs??eligible?.payload?.authorizationLatencyMs,600000),timingMonotonic:mono(dialog,click)!==null,clockDeltaMs:mono(dialog,click)!==null&&wall(dialog,click)!==null?Math.abs(mono(dialog,click)-wall(dialog,click)):null,retryCount:events.filter(x=>x.action==="AUTO_ANSWER_RETRY_SCHEDULED").length,blockedCount:events.filter(x=>/AUTO_ANSWER_(?:BLOCKED|AUTHORIZATION_BLOCKED)/.test(x.action)).length,observerRevision:REV};
      p.dispatchObserved=!!dispatch||click?.payload?.dispatchCaptureSeen===true;
      p.causalBoundary=route?"ROUTE_OBSERVED":click?"CLICK_WITHOUT_ROUTE":dialog?"NO_CLICK_OBSERVED":"EVIDENCE_INCOMPLETE";
      p.timingMonotonic=mono(dialog,click)!==null;
      p.dialogToAuthMs=mono(dialog,auth);p.authToEligibleMs=mono(auth,eligible);p.dialogToClickMs=mono(dialog,click);p.clickToRouteMs=mono(click,route);
      p.contextWindowComplete=false; // no guarantee from an attempt timeline alone
      await event("MC_ATTEMPT_TIMELINE",p,p.attemptOutcome==="ANSWERED"?"info":"warn",{tabId:tab??null});
      s.timelines[key]=true;const keys=Object.keys(s.timelines).map(Number).sort((a,b)=>a-b);for(const k of keys.slice(0,Math.max(0,keys.length-512)))delete s.timelines[k];await save(s);
    });
  }

  async function start(){installGuard();await drainOutbox();await serial(async()=>{const s=await read();await deliverPending(s);await save(s);});if(!await chrome.alarms.get(ALARM))chrome.alarms.create(ALARM,{delayInMinutes:.5,periodInMinutes:.5});}
  return {receive,probe,start,observe,archiveNext,metaSnapshot,alarm:ALARM};
}
root.SignalMissedCallObservation={reportFreshness,stamp,screen,validNotice,candidate,scan,scanDocument,pollScheduler,createNetworkTrace,createMonitor,REV,ALARM};
if(typeof document!=="undefined"&&typeof window!=="undefined"&&typeof chrome!=="undefined")startContent(window,document,chrome);
})(typeof self!=="undefined"?self:globalThis);
