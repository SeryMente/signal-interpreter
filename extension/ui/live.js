(function(){
"use strict";
var $=function(id){return document.getElementById(id)};
var items=[],sessions=[],activeSessionId=null,currentSession=null,activeSpeaker="CLIENTE",view="timeline",autoScroll=true,focusMode=false,sessionSaveTimer=null,captureState="stopped";
// OPI is an ephemeral projection in the existing TAB, never a historical
// Signal session. Only an explicit trusted click can request capture.
var opi={port:null,binding:null,ready:false,status:"Sin llamada acreditada",snapshot:null,check:0,priorRows:null,nodes:new Map()};
var sizes={compact:{width:430,height:700},normal:{width:760,height:760},reading:{width:1200,height:820}},seen={CLIENTE:0,YO:0};
function esc(v){return String(v||"").replace(/[&<>"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]})}
function time(v){try{return new Date(v).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit",second:"2-digit"})}catch(_){return"—"}}
function sessionParts(s){try{var u=new URL(String(s&&s.sourceUrl||"")),host=u.hostname.replace(/^www\./,""),path=(u.pathname||"/")+(u.search||"");return{title:s&&s.title||host||"Sesión",url:host+(path.length>48?path.slice(0,45)+"…":path)}}catch(_){return{title:s&&s.title||"Sesión",url:String(s&&s.sourceUrl||"")}}}
function normalizeSession(s){s=Object.assign({segments:[],activeSpeaker:"CLIENTE",view:"timeline",fontSize:20,autoScroll:true,compactDensity:false,voiceMap:{A:"CLIENTE",B:"YO"}},s||{});s.segments=SignalDialogue.sortSegments(Array.isArray(s.segments)?s.segments.slice(-200):[]);return s}
function upsertSession(s){if(!s||!s.id)return;var n=normalizeSession(s),i=sessions.findIndex(function(x){return x.id===n.id});if(i<0)sessions.push(n);else sessions[i]=n}
function recomputeSeen(){seen={CLIENTE:0,YO:0};items.forEach(function(x){var k=x.speaker==="YO"||x.speaker==="INTÉRPRETE"?"YO":"CLIENTE";seen[k]++})}
function renderSessionTabs(){var host=$("sessionTabsList");host.replaceChildren();if(!sessions.length){var e=document.createElement("span");e.className="session-empty";e.textContent="Abre la consola desde una pestaña para crear una sesión.";host.appendChild(e);return}sessions.forEach(function(s){var b=document.createElement("div"),o=document.createElement("button"),c=document.createElement("button"),p=sessionParts(s);b.className="session-tab"+(s.id===activeSessionId?" active":"");o.className="session-tab-main";o.type="button";o.innerHTML="<span>"+esc(p.title)+"</span><small>"+esc(p.url)+"</small>";o.onclick=function(){activateSession(s.id)};c.className="session-tab-close";c.type="button";c.textContent="×";c.onclick=function(e){e.stopPropagation();deleteSession(s.id)};b.appendChild(o);b.appendChild(c);host.appendChild(b)})}
async function deleteSession(id){var s=sessions.find(function(x){return x.id===id});if(!s||!confirm("Borrar esta sesión y su historial de transcripción?"))return;var r=await chrome.runtime.sendMessage({type:"DELETE_SIGNAL_SESSION",sessionId:id});if(r&&r.ok){sessions=sessions.filter(function(x){return x.id!==id});activeSessionId=r.activeSessionId||null;currentSession=null;items=[];if(r.session){upsertSession(r.session);applySession(r.session)}else{activeSpeaker="CLIENTE";render()}}else{$("groqText").textContent="ERROR";$('participantDetection').textContent=String(r&&r.error||"No se pudo borrar")}}
function applySession(s){currentSession=normalizeSession(s);activeSessionId=currentSession.id;items=currentSession.segments.slice(-200);activeSpeaker=currentSession.activeSpeaker||"CLIENTE";view=currentSession.view==="triptych"?"triptych":"timeline";autoScroll=currentSession.autoScroll!==false;var f=Number(currentSession.fontSize)||20;$("fontSize").value=String(f);$("fontSizeValue").textContent=f+" px";$("autoScroll").checked=autoScroll;$("compactDensity").checked=!!currentSession.compactDensity;document.documentElement.style.setProperty("--font",f+"px");document.body.classList.toggle("compact",!!currentSession.compactDensity);$("timeline").classList.toggle("hidden",view!=="timeline");$("triptych").classList.toggle("hidden",view!=="triptych");document.querySelectorAll("[data-view]").forEach(function(b){b.classList.toggle("active",b.dataset.view===view)});render()}
function persistSessionPatch(patch,immediate){if(opi.port||!activeSessionId)return;currentSession=Object.assign({},currentSession,patch);upsertSession(currentSession);renderSessionTabs();clearTimeout(sessionSaveTimer);var send=function(){chrome.runtime.sendMessage({type:"UPDATE_SIGNAL_SESSION",sessionId:activeSessionId,patch:patch}).catch(function(){})};if(immediate)send();else sessionSaveTimer=setTimeout(send,160)}
async function activateSession(id){var r=await chrome.runtime.sendMessage({type:"ACTIVATE_SIGNAL_SESSION",sessionId:id});if(r&&r.ok&&r.session){upsertSession(r.session);applySession(r.session);return}$("groqText").textContent="ERROR";$('participantDetection').textContent=String(r&&r.error||"No se pudo activar")}
function makeTurn(x){
  var n=document.createElement("article"),speaker=String(x.speaker||"UNKNOWN"),language=String(x.language||"und").toUpperCase(),source=String(x.source||"unknown"),shown=String(x.refinedText||x.text||""),original=String(x.originalText||x.rawText||"");
  n.className="turn "+(speaker==="INTÉRPRETE"||speaker==="YO"?"me":"client");
  n.innerHTML='<div class="turn-meta"><span class="name">'+esc(speaker)+'</span><span class="lang">'+esc(language)+'</span><span class="source">'+esc(source)+'</span><span class="time">'+time(x.timestamp)+'</span></div><div class="text">'+esc(shown)+'</div>';
  if(original&&original!==shown){var d=document.createElement("details"),summary=document.createElement("summary"),raw=document.createElement("div");d.className="original-text";summary.textContent="Texto original";raw.textContent=original;d.appendChild(summary);d.appendChild(raw);n.appendChild(d)}
  return n;
}

function opiReason(code){
  return ({"provider-unconfigured":"Proveedor no configurado","grant-missing":"Sin permiso vigente","session-active":"Otra sesión OPI activa",
    "identity-lost":"Identidad de llamada perdida","source-topology-unresolved":"Fuentes no acreditadas","source-unavailable":"Fuentes no disponibles",
    "outgoing-track-reference-unavailable":"Pista saliente no accesible sin intervenir la plataforma","remote-track-reference-unavailable":"Pista remota no accesible",
    "capture-permission":"Permiso no acreditado","backlog":"ASR detenido por saturación","timeout":"ASR detenido por espera agotada",
    "operator-stop":"Transcripción detenida","lab-active":"Laboratorio activo","provider-unavailable":"Proveedor no disponible"})[code]||"Transcripción no disponible";
}
function opiControls(){
  $("captureToggle").disabled=!opi.port&&!opi.ready;
  $("captureToggle").textContent=opi.port?"DETENER WHISPER":opi.ready?"INICIAR WHISPER":"CAPTURA DESACTIVADA";
  $("captureToggle").title=opi.port?"Detener únicamente Whisper":opi.status;
  $("groqText").textContent=opi.status;
}
function historicalControls(disabled){
  for(const selector of ["[data-view]","[data-speaker]","#sessionTabsList button","#sendYo","#yo","#exportDiagnostic"])
    for(const el of document.querySelectorAll(selector))el.disabled=disabled;
}
function opiRole(value){return ["CLIENTE","LEP","INTÉRPRETE"].includes(value)?value:"POR IDENTIFICAR";}
function opiClock(ms){const n=Math.max(0,Math.floor(Number(ms||0)/1000));return String(Math.floor(n/60)).padStart(2,"0")+":"+String(n%60).padStart(2,"0");}
function sameOpiRow(a,b){return a&&a.id===b.id&&a.role===b.role&&a.text===b.text&&a.language===b.language&&a.source===b.source&&a.startMs===b.startMs&&a.endMs===b.endMs&&a.overlap===b.overlap;}
function makeOpiTurn(row){
  const n=document.createElement("article"),role=opiRole(row.role),meta=document.createElement("div"),body=document.createElement("div");
  n.className="turn "+(role==="INTÉRPRETE"?"me":role==="LEP"?"professional":role==="CLIENTE"?"client":"");
  n.dataset.opiRole=role;meta.className="turn-meta";body.className="text";
  for(const [cls,value] of [["name",role],["lang",String(row.language||"und").toUpperCase()],["time",opiClock(row.startMs)]]){
    const s=document.createElement("span");s.className=cls;s.textContent=value;meta.appendChild(s);
  }
  if(row.overlap){const s=document.createElement("span");s.className="source";s.textContent="SOLAPAMIENTO";meta.appendChild(s);}
  if(role==="POR IDENTIFICAR")for(const value of ["CLIENTE","LEP"]){
    const button=document.createElement("button");button.type="button";button.className="tool";button.textContent=value;
    button.setAttribute("aria-label","Confirmar "+value);
    button.onclick=e=>{if(e.isTrusted&&opi.port)try{opi.port.postMessage({op:"assign",id:row.id,role:value});}catch{endOpi("identity-lost");}};
    meta.appendChild(button);
  }
  body.textContent=String(row.text||"");n.append(meta,body);return n;
}
function renderOpi(){
  const snapshot=opi.snapshot,rows=Array.isArray(snapshot?.rows)?snapshot.rows:[],timeline=$("timeline");
  $("readerBrand").textContent="TRANSCRIPCIÓN";historicalControls(true);
  $("timeline").classList.remove("hidden");$("triptych").classList.add("hidden");
  $("clientLane").replaceChildren();$("meLane").replaceChildren();
  $("sessionSource").textContent="Pestaña de llamada · sesión efímera";
  $("segmentCount").textContent=String(rows.length);
  $("participantSummary").textContent="3 ROLES OPI · "+new Set(rows.map(r=>opiRole(r.role)).filter(r=>r!=="POR IDENTIFICAR")).size+" IDENTIFICADOS";
  const last=rows.at(-1);$("activeSpeakerTitle").textContent=last?opiRole(last.role):"OPI";
  if(!opi.priorRows||opi.priorRows.length!==rows.length||rows.some((r,i)=>!sameOpiRow(opi.priorRows[i],r))){
    const next=new Map(),fragment=document.createDocumentFragment();
    for(const row of rows){
      const prior=opi.nodes.get(row.id),node=prior&&sameOpiRow(prior.row,row)?prior.node:makeOpiTurn(row);
      next.set(row.id,{row,node});fragment.appendChild(node);
    }
    if(!rows.length){const empty=document.createElement("p");empty.className="empty";empty.textContent="Esperando transcripción autorizada…";fragment.appendChild(empty);}
    timeline.replaceChildren(fragment);opi.nodes=next;opi.priorRows=rows;
    if(autoScroll)timeline.scrollTop=timeline.scrollHeight;
  }
  $("groqDot").classList.toggle("ok",snapshot?.state==="active");
  $("groqStatus").textContent=snapshot?.state==="active"?"OPI · WHISPER":"OPI · VERIFICANDO";
  $("audioText").textContent=snapshot?.state==="active"?"Copia ASR autorizada":"Sin captura acreditada";
  $("micText").textContent=snapshot?.state==="active"?(snapshot.microphonePaused?"ASR MIC pausado":"Sujeto al MIC oficial"):"Sin captura";
  $("readerSource").textContent="Sesión OPI efímera";$("readerInput").textContent="Copia autorizada · sin almacenamiento";
  $("participantDetection").textContent=(snapshot?.gaps?.length||0)+" interrupciones registradas";
  $("readerExplanation").textContent="La llamada conserva su audio original. Los roles requieren evidencia o confirmación; el texto se elimina al detener Whisper.";
  $("focusOverlay").classList.toggle("hidden",!focusMode);
  $("focusLabel").textContent=focusMode&&last?opiRole(last.role):"OPI";
  $("focusText").textContent=focusMode&&last?String(last.text||""):"Esperando señal…";
  opiControls();
}
function endOpi(reason="operator-stop"){
  const port=opi.port;if(!port)return;
  opi.port=null;opi.binding=null;opi.ready=false;opi.snapshot=null;opi.priorRows=null;opi.nodes.clear();opi.check++;
  opi.status=opiReason(reason);focusMode=false;
  $("timeline").replaceChildren();$("focusText").textContent="Esperando señal…";$("focusLabel").textContent="CLIENTE";
  try{port.postMessage({op:"stop"});}catch{}try{port.disconnect();}catch{}
  render();
}
async function refreshOpiAvailability(){
  if(opi.port)return;
  const epoch=++opi.check;
  try{
    const stored=await chrome.storage.local.get(["effectifState","signalLabLock"]),state=stored.effectifState||{};
    if(opi.port||epoch!==opi.check)return;
    if(stored.signalLabLock===true||state.pendingCallEnd||!Number.isSafeInteger(state.callSourceTabId)||state.callSourceTabId<0||
      typeof state.callId!=="string"||!(/^[A-Za-z0-9._~-]{1,160}$/.test(state.callId))||!Number.isFinite(Date.parse(state.callStartedAt)))throw Error("identity-lost");
    const tab=await chrome.tabs.get(state.callSourceTabId),u=new URL(tab.url);
    if(u.origin!=="https://app.cloudinterpreter.com"||u.pathname.replace(/\/$/,"")!=="/call/"+state.callId||tab.discarded===true)throw Error("identity-lost");
    const binding={tabId:tab.id,callId:state.callId,callStartedAt:state.callStartedAt};
    const ready=await chrome.tabs.sendMessage(tab.id,{type:"SIGNAL_OPI_VIEW_STATUS",binding},{frameId:0});
    if(opi.port||epoch!==opi.check)return;
    opi.ready=ready?.ok===true&&ready.configured===true&&ready.grantAvailable===true&&ready.active!==true;
    opi.binding=opi.ready?binding:null;
    opi.status=opi.ready?"Permiso pendiente de verificación":ready?.ok?(ready.configured!==true?"Proveedor no configurado":ready.active?"Otra sesión OPI activa":"Sin permiso vigente"):opiReason(ready?.reasonCode);
  }catch{if(opi.port||epoch!==opi.check)return;opi.ready=false;opi.binding=null;opi.status="Sin llamada acreditada";}
  if(!opi.port&&epoch===opi.check)opiControls();
}
function startOpi(event){
  if(!event.isTrusted)return;
  if(opi.port){endOpi();return;}
  if(!opi.ready||!opi.binding)return;
  const binding=opi.binding;opi.check++;opi.ready=false;
  let port;
  try{
    port=chrome.tabs.connect(binding.tabId,{name:"signal-opi-view/v1",frameId:0});opi.port=port;opi.status="Verificando permiso";
    opi.priorRows=null;opi.snapshot=null;opi.nodes.clear();focusMode=false;render();
    port.onMessage.addListener(m=>{
      if(opi.port!==port)return;
      if(m?.type==="stopped"){endOpi(m.reasonCode);return;}
      if(m?.type!=="snapshot"||!Number.isSafeInteger(m.sequence)||!Array.isArray(m.snapshot?.rows))return;
      opi.snapshot=m.snapshot;opi.status=m.snapshot.state==="active"?"Whisper activo":"Whisper detenido";renderOpi();
      try{port.postMessage({op:"ack",sequence:m.sequence});}catch{endOpi("identity-lost");}
    });
    port.onDisconnect.addListener(()=>{if(opi.port===port)endOpi("identity-lost");});
    port.postMessage({op:"start",explicitStart:true,binding});
  }catch{if(opi.port)endOpi("identity-lost");else{opi.status="Transcripción no disponible";opiControls();}}
}
function render(){
  if(opi.port){renderOpi();return;}
  historicalControls(false);$("readerBrand").textContent="HISTORIAL";
  $("readerSource").textContent="Historial conservado";$("readerInput").textContent="Texto; sin adquisición de audio";
  $("readerExplanation").textContent="Esta ventana conserva sesiones históricas y notas manuales. En modo historial no se adquiere ni graba audio.";
  $("participantDetection").textContent=opi.status;
  renderSessionTabs();$("sessionSource").textContent=currentSession?sessionParts(currentSession).url:"Sin URL de sesión";$("segmentCount").textContent=String(items.length);$("clientCount").textContent=seen.CLIENTE;$("meCount").textContent=seen.YO;
  $("participantSummary").textContent="2 PARTICIPANTES · "+((seen.CLIENTE?1:0)+(seen.YO?1:0))+" CON TEXTO";$("activeSpeakerTitle").textContent=activeSpeaker;
  var t=$("timeline");t.replaceChildren();if(!items.length){var e=document.createElement("p");e.className="empty";e.textContent="Sin segmentos históricos. Puedes agregar notas manuales durante la sesión.";t.appendChild(e)}else{items.forEach(function(x){t.appendChild(makeTurn(x))});if(autoScroll)t.scrollTop=t.scrollHeight}
  var c=$("clientLane"),m=$("meLane");c.replaceChildren();m.replaceChildren();items.forEach(function(x){var n=document.createElement("div");n.className="lane-item";n.innerHTML="<time>"+time(x.timestamp)+"</time><p>"+esc(x.text)+"</p>";(x.speaker==="YO"?m:c).appendChild(n)});c.scrollTop=c.scrollHeight;m.scrollTop=m.scrollHeight;
  $("captureToggle").textContent=captureState==="connected"?"DETENER CAPTURA":"INICIAR CAPTURA";$("captureToggle").disabled=true;$("captureToggle").textContent="CAPTURA DESACTIVADA";$("groqDot").classList.remove("ok");$("groqStatus").textContent="HISTORIAL · SIN CAPTURA";$("groqText").textContent="Deshabilitada";
  $("audioText").textContent="No capturado";$("micText").textContent="No capturado";opiControls();
  $("timeline").classList.toggle("hidden",view!=="timeline");$("triptych").classList.toggle("hidden",view!=="triptych");if(focusMode){$("focusOverlay").classList.remove("hidden");var last=items[items.length-1];$("focusLabel").textContent=last?last.speaker:activeSpeaker;$("focusText").textContent=last?last.text:"Esperando señal…"}else $("focusOverlay").classList.add("hidden");
}
function addSegment(e){
  var id=e.sessionId||activeSessionId;if(!id)return;
  var s=sessions.find(function(x){return x.id===id});if(!s)return;
  var seg=e.segment||e,text=String(seg.text||e.text||"").trim();if(!text)return;
  var sid=seg.id||e.segmentId||("caption-"+Date.now());
  var x={id:sid,speaker:seg.speaker||e.speaker||"UNKNOWN",role:seg.role||e.role||null,
    source:seg.source||e.source||"unknown",language:seg.language||e.language||"und",
    text:text,originalText:seg.originalText||seg.rawText||text,refinedText:seg.refinedText||null,
    confidence:Number.isFinite(Number(seg.confidence))?Number(seg.confidence):null,
    timestamp:seg.timestamp||e.timestamp||new Date().toISOString(),
    reason:seg.reason||e.reason||"transcript-segment",partial:seg.partial===true};
  var existing=(s.segments||[]).findIndex(function(q){return q.id===sid});
  if(existing>=0){if(s.segments[existing].text===text&&s.segments[existing].refinedText===x.refinedText)return;s.segments[existing]=Object.assign({},s.segments[existing],x);}
  else s.segments=(s.segments||[]).concat(x);
  s.segments=SignalDialogue.sortSegments(s.segments.slice(-200));upsertSession(s);
  if(id===activeSessionId){items=s.segments.slice(-200);currentSession=s;recomputeSeen();render();}
}
function handle(e){if(!e||!e.type)return;if(e.type==="signal.session.active"||e.type==="signal.session.updated"){var incoming=e.session?normalizeSession(e.session):null;if(incoming)upsertSession(incoming);activeSessionId=e.sessionId||activeSessionId;var s=sessions.find(function(x){return x.id===activeSessionId});if(s)applySession(s);return}if(e.type==="signal.session.deleted"){sessions=sessions.filter(function(s){return s.id!==e.sessionId});activeSessionId=e.activeSessionId||null;var next=sessions.find(function(s){return s.id===activeSessionId});if(next)applySession(next);else{currentSession=null;items=[];render()}return}if(e.type==="signal.groq.status"){captureState=e.status||"stopped";render();return}if(e.type==="signal.transcript.segment"){addSegment(e);return}if(e.type==="signal.transcript.clear"){if(e.sessionId===activeSessionId){items=[];if(currentSession)currentSession.segments=[];render()}return}}
 
function exportDiagnostic(){Promise.all([KhoraTelemetryDB.getEvents(),KhoraTelemetryDB.stats(),chrome.storage.local.get(["effectifObservabilityExport"])]).then(function(rs){var log=rs[0]||[];var latest=rs[2].effectifObservabilityExport||{};var payload={schema:"signal-interpreter-diagnostic/v5",exportedAt:new Date().toISOString(),extensionVersion:chrome.runtime.getManifest().version,captureScope:"disabled",rawTranscriptIncluded:false,rawAudioIncluded:false,eventsCount:log.length,events:log.map(function(e){var p=e.payload||{};return{action:/^[A-Z0-9_]+$/.test(e.action||"")?e.action:"UNKNOWN",timestamp:e.timestamp,level:/^(info|warn|error)$/.test(e.level||"")?e.level:"info",reasonCode:/^[a-z0-9-]{1,100}$/.test(p.reasonCode||"")?p.reasonCode:null};}),lastExport:{status:latest.status||null,ackedSequence:Number(latest.ackedSequence||0)}};var b=new Blob([JSON.stringify(payload,null,2)],{type:"application/json"}),u=URL.createObjectURL(b),a=document.createElement("a");a.href=u;a.download="signal-interpreter-metadata-"+new Date().toISOString().replace(/[:.]/g,"-")+".json";a.click();setTimeout(function(){URL.revokeObjectURL(u)},2000);}).catch(function(){$("groqText").textContent="Error de exportación";});}
function setView(v){if(opi.port)return;view=v;persistSessionPatch({view:v},true);render()}
function applySize(name){var x=sizes[name];if(!x)return;chrome.windows.getCurrent().then(function(w){return chrome.windows.update(w.id,x)}).catch(function(){})}
function saveBounds(){chrome.windows.getCurrent().then(function(w){localStorage.setItem("signalLiveBounds",JSON.stringify({left:w.left,top:w.top,width:w.width,height:w.height,state:w.state}))}).catch(function(){})}
function restoreBounds(){try{var x=JSON.parse(localStorage.getItem("signalLiveBounds")||"null");if(x)chrome.windows.getCurrent().then(function(w){chrome.windows.update(w.id,{left:x.left,top:x.top,width:x.width,height:x.height,state:x.state==="normal"?"normal":w.state})}).catch(function(){})}catch(_){} }
document.querySelectorAll("[data-speaker]").forEach(function(b){b.onclick=function(){activeSpeaker=b.dataset.speaker;persistSessionPatch({activeSpeaker:activeSpeaker},true);render()}});
document.querySelectorAll("[data-view]").forEach(function(b){b.onclick=function(){setView(b.dataset.view)}});
$("captureToggle").onclick=startOpi;
$("clear").onclick=function(e){if(opi.port){if(e.isTrusted)endOpi();return;}if(activeSessionId)chrome.runtime.sendMessage({type:"CLEAR_SIGNAL_INTERPRETER_TRANSCRIPT",sessionId:activeSessionId})};
$("exportDiagnostic").onclick=exportDiagnostic;
$("syncDiagnostic").onclick=function(){var b=$("syncDiagnostic");b.disabled=true;chrome.runtime.sendMessage({type:"SIGNAL_OBSERVATION_SYNC_NOW"}).finally(function(){b.disabled=false})};
$("scrollLive").onclick=function(){autoScroll=true;$("autoScroll").checked=true;$("timeline").scrollTop=$("timeline").scrollHeight};
$("focusBtn").onclick=function(){focusMode=!focusMode;render()};$("focusExit").onclick=function(){focusMode=false;render()};
$("sizeMenu").onclick=function(){$("sizeMenuPanel").classList.toggle("hidden")};document.querySelectorAll("[data-size]").forEach(function(b){b.onclick=function(){applySize(b.dataset.size);$("sizeMenuPanel").classList.add("hidden")}});
$("fontSize").oninput=function(){document.documentElement.style.setProperty("--font",this.value+"px");$("fontSizeValue").textContent=this.value+" px";persistSessionPatch({fontSize:Number(this.value)},false)};
$("autoScroll").onchange=function(){autoScroll=this.checked;persistSessionPatch({autoScroll:autoScroll},true)};$("compactDensity").onchange=function(){document.body.classList.toggle("compact",this.checked);persistSessionPatch({compactDensity:this.checked},true)};
$("timeline").onscroll=function(){var t=$("timeline");autoScroll=t.scrollHeight-t.scrollTop-t.clientHeight<80;$("autoScroll").checked=autoScroll};
document.addEventListener("keydown",function(e){if(e.target&&/TEXTAREA|INPUT/.test(e.target.tagName))return;if(opi.port){if(e.key==="Escape"){focusMode=false;renderOpi();}return;}if(e.key==="1"){activeSpeaker="CLIENTE";persistSessionPatch({activeSpeaker:activeSpeaker},true);render()}if(e.key==="2"){activeSpeaker="YO";persistSessionPatch({activeSpeaker:activeSpeaker},true);render()}if(e.key.toLowerCase()==="t")setView("timeline");if(e.key.toLowerCase()==="g")setView("triptych");if(e.key.toLowerCase()==="f"){focusMode=true;render()}if(e.key==="Escape"){focusMode=false;render()}});
$("sendYo").onclick=function(){if(opi.port)return;var v=$("yo").value.trim();if(!v||!activeSessionId)return;chrome.runtime.sendMessage({type:"ADD_SIGNAL_SESSION_SEGMENT",sessionId:activeSessionId,text:v,speaker:"YO"}).then(function(r){if(r&&r.ok&&r.session){upsertSession(r.session);applySession(r.session);$("yo").value=""}})};
chrome.runtime.onMessage.addListener(function(m){if(m&&m.type==="SIGNAL_INTERPRETER_EVENT")handle(m.event)});
chrome.runtime.sendMessage({type:"GET_SIGNAL_INTERPRETER_STATE"}).then(function(r){
  if(!r||!r.ok)return;
  sessions=(r.sessions||[]).map(normalizeSession);activeSessionId=r.activeSessionId||null;
  var s=sessions.find(function(x){return x.id===activeSessionId})||sessions[sessions.length-1];
  if(s){
    if(Array.isArray(r.transcript))s.segments=r.transcript.slice(-100);
    applySession(s);
    (r.captionHistory||[]).forEach(function(seg){
      if(!seg||!seg.id||!seg.text)return;
      var existing=(s.segments||[]).findIndex(function(x){return x.id===seg.id});
      var row={id:seg.id,speaker:seg.speaker==="YO"?"YO":"CLIENTE",text:seg.text,timestamp:seg.timestamp,
        source:seg.source,language:seg.language,originalText:seg.text,reason:seg.reason};
      if(existing>=0)s.segments[existing]=Object.assign({},s.segments[existing],row);else s.segments=(s.segments||[]).concat(row);
    });
    s.segments=SignalDialogue.sortSegments((s.segments||[]).slice(-200));items=s.segments.slice(-200);currentSession=s;recomputeSeen();
  }
  captureState=r.groq&&r.groq.status||"stopped";render();restoreBounds();
}).catch(function(){restoreBounds();render()});
window.addEventListener("beforeunload",function(){if(opi.port)endOpi();saveBounds();chrome.runtime.sendMessage({type:"SIGNAL_LIVE_CONSOLE_CLOSE"}).catch(function(){})});
document.body.classList.add("reader-fullwidth");
if ($("toggleTools")) $("toggleTools").onclick=function(){
  var open=document.body.classList.toggle("reader-tools-open");
  document.body.classList.toggle("reader-fullwidth",!open);
  this.setAttribute("aria-expanded",open?"true":"false");
  this.textContent=open?"CERRAR CONTROLES":"CONTROLES";
};
render();
void refreshOpiAvailability();
window.addEventListener("focus",()=>void refreshOpiAvailability());
chrome.storage.onChanged.addListener((changes,area)=>{
  if(area!=="local")return;
  const a=changes.effectifState?.oldValue,b=changes.effectifState?.newValue;
  if(changes.signalLabLock||changes.effectifState&&["callId","callSourceTabId","callStartedAt","pendingCallEnd"].some(k=>a?.[k]!==b?.[k])){
    if(opi.port&&(changes.signalLabLock?.newValue===true||!b||b.callId!==opi.binding?.callId||b.callSourceTabId!==opi.binding?.tabId||b.callStartedAt!==opi.binding?.callStartedAt||b.pendingCallEnd))endOpi("identity-lost");
    if(!opi.port)void refreshOpiAvailability();
  }
});
})();
