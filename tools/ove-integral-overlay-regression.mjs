// Synthetic UI regression, no portal/network, no audio, microphone or live call.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {pathToFileURL} from "node:url";
const require=createRequire(import.meta.url);
function generateStart(base,dir){
const fs=require("fs"),path=require("path");const cand=base;
const load=p=>({widget:fs.readFileSync(path.join(p,"extension/quick-autoanswer-widget.js"),"utf8"),html:fs.readFileSync(path.join(p,"extension/ui/popup.html"),"utf8"),css:fs.readFileSync(path.join(p,"extension/ui/popup.css"),"utf8"),navigation:fs.readFileSync(path.join(p,"extension/ui/dashboard-navigation.js"),"utf8"),popup:fs.readFileSync(path.join(p,"extension/ui/popup.js"),"utf8")});
async function run(spec){
const results=[],errors=[];const wait=()=>new Promise(r=>setTimeout(r,0));const flush=async()=>{for(let i=0;i<12;i++)await Promise.resolve();};
function result(group,label,ok,detail){results.push({group,label,pass:!!ok,detail});}
const id="signal-interpreter-quick-autoanswer-widget";
function frame(width=1000){const f=document.createElement("iframe");f.style.cssText="display:block;width:"+width+"px;height:700px;border:0;";document.body.append(f);return f;}
async function setup(src){
 const f=frame(),win=f.contentWindow,doc=f.contentDocument;doc.body.style.margin="0";
 let now=0,nextId=0;const timers=new Map();
 function set(cb,ms,period=0){const key=++nextId;timers.set(key,{cb,at:now+Math.max(1,Number(ms)||1),period});return key;}
 function clear(key){timers.delete(key);}
 async function advance(ms){const end=now+ms;let loops=0;
  while(true){const due=[...timers].filter(([,v])=>v.at<=end).sort((a,b)=>a[1].at-b[1].at||a[0]-b[0])[0];if(!due)break;if(++loops>30000)throw Error("timer spin");
   const [key,t]=due;now=t.at;if(t.period)t.at+=t.period;else timers.delete(key);t.cb();await flush();
  }now=end;await flush();
 }
 function event(){const list=new Set();return {addListener:cb=>list.add(cb),removeListener:cb=>list.delete(cb),fire:(...a)=>{for(const cb of [...list])cb(...a)},get count(){return list.size}};}
 const msg=event(),storage=event(),calls=[],queue=[];
 let config={overlaysGlobalEnabled:true,quickAutoAnswerWidgetEnabled:true,autoAnswerEnabled:false,presenceIdleSeconds:300},state={},lab=false;
 const location={origin:"https://app.cloudinterpreter.com",pathname:"/profile/fixture"};
 const history={pushState(a,b,url){location.pathname=url;},replaceState(a,b,url){location.pathname=url;}};
 const safe=()=>({ok:true,allowed:true,visible:config.overlaysGlobalEnabled!==false&&config.quickAutoAnswerWidgetEnabled!==false,activeCall:!!state.callId,autoAnswerEnabled:config.autoAnswerEnabled,armed:config.autoAnswerEnabled,idleSeconds:config.presenceIdleSeconds,presence:{reason:"manual-pause"},labLocked:lab});
 const updateConfig=patch=>{const oldValue=config;config={...config,...patch};storage.fire({effectifConfig:{oldValue,newValue:config}},"local")};
 const updateState=patch=>{const oldValue=state;state={...state,...patch};storage.fire({effectifState:{oldValue,newValue:state}},"local")};
 const chrome={runtime:{onMessage:msg,sendMessage:m=>{calls.push({type:m.type,at:now});if(m.type==="SIGNAL_PROFILE_WIDGET_STATUS"){if(queue.length){const v=queue.shift();return typeof v==="function"?v():Promise.resolve(v);}return Promise.resolve(safe());}
 if(m.type==="SIGNAL_PROFILE_WIDGET_HIDE"){updateConfig({quickAutoAnswerWidgetEnabled:false});return Promise.resolve({ok:true,hidden:true});}
 if(m.type==="SIGNAL_PROFILE_WIDGET_ARM"){updateConfig({autoAnswerEnabled:true});return Promise.resolve({ok:true});}
 if(m.type==="SIGNAL_PROFILE_WIDGET_PAUSE"){updateConfig({autoAnswerEnabled:false});return Promise.resolve({ok:true});}
 if(m.type==="SIGNAL_PROFILE_WIDGET_IDLE_SET"){updateConfig({presenceIdleSeconds:m.idleSeconds,autoAnswerEnabled:false});return Promise.resolve({ok:true,confirmationRequired:true});}
 return Promise.resolve({ok:false});}},storage:{onChanged:storage}};
 const globals={};
 const exec=()=>Function("window","document","location","history","chrome","performance","setInterval","clearInterval","setTimeout","clearTimeout","globalThis",src)(win,doc,location,history,chrome,{now:()=>now},(cb,ms)=>set(cb,ms,ms),clear,set,clear,globals);
 const node=()=>doc.getElementById(id),visible=()=>{const n=node();return !!n&&win.getComputedStyle(n).display!=="none"&&n.getBoundingClientRect().width>0;};
 exec();await flush();
 const change=(role,checked)=>{const n=node()?.querySelector('[data-role="'+role+'"]');if(!n)return false;n.checked=checked;n.dispatchEvent(new win.Event("change",{bubbles:true}));return true;};
 return {f,win,doc,advance,exec,node,visible,queue,calls,msg,storage,updateConfig,updateState,safe,history,change,close:()=>f.remove()};
}
async function checkWidget(group,src){
 let t;
 async function test(label,fn){try{t=await setup(src);const v=await fn(t);result(group,label,v.pass,v.detail);}catch(e){result(group,label,false,String(e.stack||e));}finally{t?.close();t=null;}}
 await test("stable-idle-dom",async t=>{const n=t.node();let count=0;const m=new t.win.MutationObserver(r=>count+=r.length);m.observe(n,{subtree:true,attributes:true,childList:true,characterData:true});await t.advance(5000);await wait();m.disconnect();return {pass:t.visible()&&t.node()===n&&count===0,detail:{mutations:count,statusQueries:t.calls.filter(c=>c.type.endsWith("_STATUS")).length}};});
 await test("alternating-status-failure-does-not-flash",async t=>{const n=t.node();const bad={ok:false};t.queue.push(bad,t.safe(),bad,t.safe(),bad,t.safe());let samples=[];for(let i=0;i<6;i++){await t.advance(1000);samples.push(t.visible());}await t.advance(1000);return {pass:samples.every(x=>!x)&&t.visible()&&t.node()===n,detail:{samples,restored:t.visible(),sameNode:t.node()===n}};});
 await test("hide-then-menu-restore",async t=>{const n=t.node();t.change("visibility",false);await flush();await t.advance(150);const hidden=!t.visible();t.updateConfig({quickAutoAnswerWidgetEnabled:true});await t.advance(2400);return {pass:hidden&&t.visible()&&t.node()===n&&!t.node().querySelector('[data-role=toggle]').disabled,detail:{hidden,restored:t.visible(),sameNode:t.node()===n}};});
 await test("stale-positive-after-force-remove",async t=>{let resolve;t.queue.push(()=>new Promise(r=>resolve=r));await t.advance(1000);t.msg.fire({type:"SIGNAL_PROFILE_WIDGET_FORCE_REMOVE"});const hidden=!t.visible();resolve(t.safe());await flush();const staysHidden=!t.visible();t.updateState({callId:"synthetic-call"});await t.advance(2000);return {pass:hidden&&staysHidden&&!t.visible(),detail:{hidden,staysHidden,callHidden:!t.visible()}};});
 await test("active-call-immediate-hide",async t=>{t.updateState({callId:"synthetic-call"});const immediate=!t.visible();await t.advance(2000);const hidden=!t.visible();t.updateState({callId:null});await t.advance(2200);return {pass:immediate&&hidden&&t.visible(),detail:{immediate,hidden,restored:t.visible()}};});
 await test("missing-active-call-evidence",async t=>{const x=t.safe();delete x.activeCall;t.queue.push(x);await t.advance(1000);return {pass:!t.visible(),detail:{visible:t.visible()}};});
 await test("status-timeout-fail-closed",async t=>{t.queue.push(()=>new Promise(()=>{}));await t.advance(4100);return {pass:!t.visible(),detail:{visible:t.visible()}};});
 await test("unrelated-storage-does-not-poll",async t=>{const n=t.calls.length;for(let i=0;i<15;i++){t.updateState({unrelatedCounter:i});await flush();}await t.advance(100);return {pass:t.calls.length===n,detail:{extraQueries:t.calls.length-n}};});
 await test("global-hide-and-restore",async t=>{t.updateConfig({overlaysGlobalEnabled:false});const immediate=!t.visible();await t.advance(1100);const off=!t.visible();t.updateConfig({overlaysGlobalEnabled:true});await t.advance(2400);return {pass:immediate&&off&&t.visible(),detail:{immediate,off,restored:t.visible()}};});
 await test("route-exit-and-reentry",async t=>{t.history.pushState(null,"","/call/fixture");const exit=!t.visible();await t.advance(1000);t.history.pushState(null,"","/profile/fixture");await t.advance(2200);return {pass:exit&&t.visible(),detail:{exit,restored:t.visible()}};});
 await test("duplicate-injection-single-listeners",async t=>{const n=t.node();t.exec();await flush();await t.advance(1000);return {pass:t.msg.count===1&&t.storage.count===1&&t.node()===n&&t.doc.querySelectorAll("#"+id).length===1,detail:{messageListeners:t.msg.count,storageListeners:t.storage.count,sameNode:t.node()===n}};});
 await test("disposal-removes-listeners",async t=>{t.win.dispatchEvent(new t.win.PageTransitionEvent("pagehide",{persisted:false}));await flush();return {pass:!t.node()&&t.msg.count===0&&t.storage.count===0,detail:{node:!!t.node(),msg:t.msg.count,storage:t.storage.count}};});
 await test("presence-toggle-contract",async t=>{t.change("toggle",true);await flush();await t.advance(200);const on=t.node().querySelector('[data-role=toggle]').checked;t.change("toggle",false);await flush();await t.advance(200);return {pass:on&&!t.node().querySelector('[data-role=toggle]').checked&&t.calls.some(x=>x.type==="SIGNAL_PROFILE_WIDGET_ARM")&&t.calls.some(x=>x.type==="SIGNAL_PROFILE_WIDGET_PAUSE"),detail:{on,off:!t.node().querySelector('[data-role=toggle]').checked}};});
}
async function checkMenu(group,s,width){
 const f=frame(width),win=f.contentWindow,doc=f.contentDocument;
 try{
 const html=s.html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,"").replace(/<link\b[^>]*>/gi,"").replace(/<\/head>/i,"<style>"+s.css+"</style></head>");
 doc.open();doc.write(html);doc.close();win.eval(s.navigation);
 const panel=doc.getElementById("dashboard-panel-overlays"),tab=doc.getElementById("dashboard-tab-overlays");tab?.click();await wait();
 const prefix='    $("overlayEnabled").checked = !!config.overlayEnabled;',suffix='    if ($("transcriptionStatus"))';
 const start=s.popup.indexOf(prefix),end=s.popup.indexOf(suffix,start);if(start<0||end<0)throw Error("popup block missing");
 const render=win.Function("$","config",s.popup.slice(start,end));
 const get=id=>doc.getElementById(id);
 const controls=["overlaysGlobalEnabled","quickAutoAnswerWidgetEnabled","overlayEnabled"];
 result(group,"menu-visible-"+width,!!panel&&!panel.hidden&&tab.getAttribute("aria-selected")==="true"&&controls.every(id=>panel.contains(get(id))&&get(id).getBoundingClientRect().width>0)&&doc.querySelector(".shell").dataset.dashboardState==="ready",{labels:controls.map(id=>get(id)?.closest("label")?.innerText),panelWidth:panel?.getBoundingClientRect().width});
 const label=get("quickAutoAnswerWidgetEnabled")?.closest("label").innerText;
 result(group,"start-overlay-explicit-"+width,/Inicio/.test(label||""),label);
 const automatic=get("automaticOverlaysCard");
 result(group,"automatic-inventory-readonly-"+width,!!automatic&&["Recordatorio MIC","Aviso de llamada entrante","Máscara de privacidad"].every(x=>automatic.innerText.includes(x))&&!automatic.querySelector("input,button,select"),automatic?.innerText||null);
 let good=true,states=[];
 for(const global of [false,true])for(const quick of [false,true])for(const earn of [false,true]){
 render(get,{overlaysGlobalEnabled:global,quickAutoAnswerWidgetEnabled:quick,overlayEnabled:earn});
 const m=get("overlaysGlobalEnabled"),q=get("quickAutoAnswerWidgetEnabled"),e=get("overlayEnabled");
 const labels=[get("overlayGlobalState")?.innerText,get("quickOverlayState")?.innerText,get("earningsOverlayState")?.innerText];
 const correct=m.checked===(global&&quick&&earn)&&m.indeterminate===(global&&!(quick&&earn))&&q.checked===quick&&e.checked===earn&&labels.every(Boolean)&&(!global&&quick?labels[1].includes("pausa global"):true);
 states.push({global,quick,earn,correct});good&&=correct;
 }
 result(group,"eight-preference-combinations-"+width,good,states);
 result(group,"no-horizontal-overflow-"+width,doc.documentElement.scrollWidth<=doc.documentElement.clientWidth+2,{scroll:doc.documentElement.scrollWidth,width:doc.documentElement.clientWidth});
 }catch(e){result(group,"menu-exception-"+width,false,String(e.stack||e));}finally{f.remove();}
}
try{for(const group of ["candidate"]){await checkWidget(group,spec[group].widget);for(const width of [1366,390])await checkMenu(group,spec[group],width);}}catch(e){errors.push(String(e.stack||e));}
const counts={};for(const group of ["candidate"]){const r=results.filter(x=>x.group===group);counts[group]={total:r.length,pass:r.filter(x=>x.pass).length,failed:r.filter(x=>!x.pass).map(x=>x.label)};}
const out={status:errors.length||counts.candidate.total!==23||counts.candidate.pass!==23?"FAIL":"PASS",counts,errors,results,qualification:"Exact packaged JS in actual Chromium DOM, fake clock and mocked extension IPC, actual menu navigation, isolated overlay preference render block; no live portal, provider, audio, microphone, install or account."};window.fixtureResult=out;document.getElementById("result").textContent=JSON.stringify(out);
}
const spec={candidate:load(cand)};const json=JSON.stringify(spec).replace(/</g,"\\u003c");const html="<!doctype html><meta charset=utf-8><meta http-equiv='Content-Security-Policy' content=\"default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; frame-src 'self'; connect-src 'none'; media-src 'none'; img-src 'none'\"><title>OVE widget lifecycle and menu</title><pre id='result'>PENDING</pre><script>("+run.toString()+")("+json+");</script>";
fs.writeFileSync(path.join(dir,"fixture-dinamica.html"),html,"utf8");
}
function generateGeometry(base,dir){
const fs=require("fs"),path=require("path");
const candidate=base;
function load(p){
const s=fs.readFileSync(path.join(p,"extension/content.js"),"utf8").replace(/\r\n/g,"\n");
function cut(a,b){const x=s.indexOf(a),y=s.indexOf(b,x+a.length);if(x<0||y<0)throw Error("source anchor "+a);return s.slice(x,y);}
const placement=s.includes("// SI-CALL-OVERLAY-PLACEMENT BEGIN")?cut("  // SI-CALL-OVERLAY-PLACEMENT BEGIN","  // SI-CALL-OVERLAY-PLACEMENT END"):"";
return {placement,stop:cut("  function stopOverlay(reason) {","  function isRatingRoute()"),mic:cut("  function removeCallMicrophoneReminder(reason) {","  function reportOverlayLifecycle("),income:cut("  function ensureOverlay() {","  function installNavigationObservers()"),privacy:cut('if (message && message.type === "EFFECTIF_SCREENSHOT_PREPARE") {','if (message && message.type === "EFFECTIF_HOTLOAD_REPLACE") {')};
}
async function run(spec){
const results=[],errors=[];
const wait=ms=>new Promise(r=>setTimeout(r,ms));
function result(group,label,pass,detail){results.push({group,label,pass:!!pass,detail});}
const eid="signal-interpreter-earnings-overlay",mid="signal-interpreter-call-mic-reminder";
function frame(w,h){const f=document.createElement("iframe");f.style.cssText="display:block;width:"+w+"px;height:"+h+"px;border:0";document.body.append(f);return f;}
function setup(src,w=1000,h=700){
 const f=frame(w,h),win=f.contentWindow,doc=f.contentDocument;doc.body.style.cssText="margin:0;overflow:hidden;";
 const calls=[],events=[],storage={};
 const chrome={runtime:{sendMessage(m,cb){calls.push(m.type);if(m.type==="SIGNAL_PRESENCE_CONFIG_PATCH"){Object.assign(storage,m.patch);return Promise.resolve({ok:true});}if(cb)cb({ok:true,verified:true,muted:true});return Promise.resolve({ok:true});}},storage:{local:{get(_keys,cb){cb({effectifConfig:storage,effectifState:{}});}}}};
 const prefix=`
 var overlayHost=null,overlayRoot=null,microphoneReminderHost=null,microphoneReminderRoot=null;
 var microphoneReminderBusy=false,microphoneReminderError="",overlayTimer=null,overlayLifecycleActive=true,overlayLifecycleCallId="fixture",overlayRatingStopEmitted=false,overlayLastVisibility=null,overlayPeriod="today",overlayCurrency="USD",overlayChartRenderKey=null,overlayChartRenderAt=0,screenshotOverlayPreviousVisibility=null,screenshotOverlayInProgress=false;
 var config={overlayEnabled:true,overlaysGlobalEnabled:true,overlayCompact:true,overlayMinimized:false};
 var state={callStartedAt:"2026-12-09T00:00:00Z",microphoneMuted:true,microphoneOutputMuted:true,microphoneMuteStatus:"applied",microphoneOutputStatus:"applied"};
 var runtimeMarker={active:true},integrity={extensionDomWrites:0},call="fixture",rating=false,amount=2,chartWrites=0,hiddenReports=0;
 function currentCallId(){return call;}function isRatingRoute(){return rating;}function ratingStarsVisible(){return rating;}
 function earningsOverlayEnabled(){return config.overlayEnabled!==false&&config.overlaysGlobalEnabled!==false;}
 function activateOverlayForCall(id){overlayLifecycleActive=true;overlayLifecycleCallId=id;}
 function reconcileOverlayDateRollover(){}function emit(action,payload){events.push(action);}
 function reportOverlayLifecycle(action,payload){events.push(action);if(action==="EARNINGS_OVERLAY_NOT_VISIBLE")hiddenReports++;}
 function earningsNow(){return {totalUsd:amount,liveUsd:amount/2,fx:18,fxDate:"2026-12-09",modality:"OPI",liveSeconds:42};}
 function localDay(){return "2026-12-09";}function money(n,c,d){return (c==="USD"?"US$":"MX$")+n.toFixed(d);}
 function callStatsForPeriod(){return {completed:2,unfinished:0,missed:1,total:4,active:true};}
 function renderOverlayChart(c){chartWrites++;c.innerHTML="<div class='chart-empty'>Fixture chart</div>";}
 function requestOverlayEarnings(){}function requestOverlayChart(){}
 `;
 const suffix=`
 function privacy(message){var sendResponse=function(){};${src.privacy}}
 return {render:renderOverlay,stop:stopOverlay,mic:syncCallMicrophoneReminder,removeMic:removeCallMicrophoneReminder,privacy:privacy,
 layout:function(){if(typeof layoutCallOverlays==="function")layoutCallOverlays();},
 update:function(p){Object.assign(config,p);renderOverlay();},
 setState:function(p){Object.assign(state,p);renderOverlay();syncCallMicrophoneReminder();},
 setPeriod:function(p){overlayPeriod=p;renderOverlay();},
 setAmount:function(p){amount=p;renderOverlay();},
 end:function(){call=null;renderOverlay();syncCallMicrophoneReminder();},
 setRating:function(){rating=true;renderOverlay();syncCallMicrophoneReminder();},
 root:function(){return overlayRoot;},micRoot:function(){return microphoneReminderRoot;},
 charts:function(){return chartWrites;},idle:function(){return typeof callPlacementTimer==="undefined"?null:callPlacementTimer===null;}};`;
 const env=win.Function("chrome","events",prefix+src.placement+src.stop+src.mic+src.income+suffix)(chrome,events);
 function node(id=eid){return doc.getElementById(id);}
 function visible(id=eid){const n=node(id);return !!n&&win.getComputedStyle(n).visibility!=="hidden"&&win.getComputedStyle(n).display!=="none"&&n.getBoundingClientRect().width>0;}
 function rect(el){const r=el.getBoundingClientRect();return {left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:r.width,height:r.height};}
 function intersects(a,b,g=0){return a.left<b.right+g&&a.right>b.left-g&&a.top<b.bottom+g&&a.bottom>b.top-g;}
 function safeAgainst(els,id=eid,g=0){if(!visible(id))return true;const a=rect(node(id));return els.every(el=>!intersects(a,rect(el),g));}
 function hit(el){const r=rect(el),target=doc.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return target===el||el.contains(target);}
 function panel({left,top=8,width=245,height=280,semantic=true}={}){
   const el=doc.createElement("div");if(semantic)el.setAttribute("data-testid","dialpad");
   el.style.cssText="position:fixed;left:"+left+"px;top:"+top+"px;width:"+width+"px;height:"+height+"px;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));grid-template-rows:repeat(4,minmax(0,1fr));gap:5px;padding:5px;box-sizing:border-box;z-index:2;background:#234;";
   const keys="123456789*0#".split("").map(k=>{const b=doc.createElement("button");b.textContent=k;b.style.cssText="min-width:0;min-height:0";el.append(b);return b;});
   doc.body.append(el);return {el,keys};
 }
 function block(left,top,width,height,role="dialog"){const b=doc.createElement("div");b.setAttribute("role",role);b.style.cssText="position:fixed;left:"+left+"px;top:"+top+"px;width:"+width+"px;height:"+height+"px;z-index:2;background:#678;";doc.body.append(b);return b;}
 async function settle(ms=60){await wait(ms);}
 function close(){try{env.end();}finally{f.remove();}}
 return {f,win,doc,env,node,visible,rect,intersects,safeAgainst,hit,panel,block,settle,close,calls,events};
}
async function tests(group,src){
 let t;
 async function test(label,w,h,fn){
  try{t=setup(src,w,h);const r=await fn(t);result(group,label,r.pass,r.detail);}catch(e){result(group,label,false,String(e.stack||e));}finally{t?.close();t=null;}
 }
 await test("dialpad-visible-on-mount",1000,700,async t=>{
   const p=t.panel({left:747});t.env.render();await t.settle();
   const visible=t.visible(),safe=t.safeAgainst([p.el]),keys=p.keys.filter(t.hit).length;
   return {pass:visible&&safe&&keys===12,detail:{visible,safe,keys,overlay:t.node()&&t.rect(t.node())}};
 });
 await test("dialpad-opens-later-same-host",1000,700,async t=>{
   t.env.render();await t.settle();const n=t.node(),r=t.rect(n);
   const p=t.panel({left:Math.max(0,Math.min(755,r.left)),top:Math.max(0,Math.min(420,r.top))});
   await t.settle(100);const keys=p.keys.filter(t.hit).length;
   return {pass:t.node()===n&&t.visible()&&t.safeAgainst([p.el])&&keys===12,detail:{sameHost:t.node()===n,visible:t.visible(),keys,old:r,new:t.rect(n)}};
 });
 await test("unnamed-keypad-full-rectangle",1000,700,async t=>{
   const p=t.panel({left:748,semantic:false});t.env.render();await t.settle();
   const keys=p.keys.filter(t.hit).length,all=p.keys.map(t.rect),box={left:Math.min(...all.map(x=>x.left)),top:Math.min(...all.map(x=>x.top)),right:Math.max(...all.map(x=>x.right)),bottom:Math.max(...all.map(x=>x.bottom))};
   const safe=!t.visible()||!t.intersects(t.rect(t.node()),box);
   return {pass:t.visible()&&safe&&keys===12,detail:{safe,keys}};
 });
 await test("narrow-compact-keeps-amount",500,520,async t=>{
   const p=t.panel({left:240,top:0,width:260,height:520});t.env.render();await t.settle(100);
   const n=t.node(),root=t.env.root(),amount=root.getElementById("amount"),live=root.getElementById("live");
   const compact=root.querySelector(".card").classList.contains("si-space-saving"),keys=p.keys.filter(t.hit).length,amountVisible=amount.getBoundingClientRect().height>0,liveVisible=live.getBoundingClientRect().height>0;
   return {pass:t.visible()&&compact&&t.safeAgainst([p.el])&&keys===12&&amountVisible&&liveVisible,detail:{compact,mode:n.getAttribute("data-si-placement"),keys,amountVisible,liveVisible,rect:t.rect(n)}};
 });
 await test("compact-restores-full-on-space-release",500,520,async t=>{
   const p=t.panel({left:240,top:0,width:260,height:520});t.env.render();await t.settle();const n=t.node(),compact=t.env.root().querySelector(".card").classList.contains("si-space-saving");p.el.remove();await t.settle(100);
   return {pass:compact&&t.visible()&&t.node()===n&&!t.env.root().querySelector(".card").classList.contains("si-space-saving"),detail:{compact,restored:t.node()?.getAttribute("data-si-placement"),same:n===t.node()}};
 });
 await test("no-safe-space-suppresses-and-restores",400,440,async t=>{
   t.env.render();await t.settle();const n=t.node();const b=t.block(0,0,400,440);await t.settle(100);
   const hidden=!t.visible(),inert=n.inert,passThrough=n.style.pointerEvents==="none",same=t.node()===n;b.remove();await t.settle(100);
   return {pass:hidden&&inert&&passThrough&&same&&t.visible()&&t.node()===n,detail:{hidden,inert,passThrough,same,restored:t.visible()}};
 });
 await test("native-call-controls-prioritized",1050,700,async t=>{
   const buttons=[];for(const [i,[x,y]] of [[0,[12,12]],[1,[950,12]],[2,[12,645]],[3,[950,645]],[4,[500,12]]]){const el=t.doc.createElement("button");el.setAttribute("aria-label","Control nativo "+i);el.style.cssText="position:fixed;left:"+x+"px;top:"+y+"px;width:85px;height:43px;z-index:2";t.doc.body.append(el);buttons.push(el);}
   t.env.render();await t.settle();const hit=buttons.filter(t.hit).length;
   return {pass:t.visible()&&t.safeAgainst(buttons)&&hit===buttons.length,detail:{hit,total:buttons.length}};
 });
 await test("mic-reminder-and-earnings-nonoverlap",620,580,async t=>{
   const p=t.panel({left:370,top:0,width:250,height:580});t.env.render();t.env.mic();await t.settle(100);
   const a=t.node(),b=t.node(mid),both=t.visible()&&t.visible(mid),safe=t.safeAgainst([p.el])&&t.safeAgainst([p.el],mid),different=!both||!t.intersects(t.rect(a),t.rect(b));
   return {pass:both&&safe&&different&&p.keys.every(t.hit),detail:{both,safe,different,earn:a&&t.rect(a),mic:b&&t.rect(b)}};
 });
 await test("incoming-notice-space-reserved",1000,700,async t=>{
   const n=t.doc.createElement("div");n.setAttribute("data-signal-incoming-notice","");n.style.cssText="position:fixed;top:8px;right:8px;width:310px;height:90px;z-index:2147483647";t.doc.body.append(n);t.env.render();t.env.mic();await t.settle(100);
   return {pass:t.visible()&&t.visible(mid)&&t.safeAgainst([n])&&t.safeAgainst([n],mid),detail:{income:t.visible(),mic:t.visible(mid),safe:t.safeAgainst([n])&&t.safeAgainst([n],mid)}};
 });
 await test("resize-adaptive-and-key-hit",1000,700,async t=>{
   const p=t.panel({left:750});t.env.render();await t.settle();const n=t.node();t.f.style.width="430px";p.el.style.left="215px";p.el.style.width="215px";p.el.style.height="700px";await t.settle(150);
   const keys=p.keys.filter(t.hit).length;
   return {pass:t.node()===n&&t.safeAgainst([p.el])&&keys===12&&(!t.visible()||t.rect(n).right<=430),detail:{keys,visible:t.visible(),same:n===t.node(),rect:t.rect(n)}};
 });
 await test("moving-panel-repositions-without-overlap",1000,700,async t=>{
   t.env.render();await t.settle();const n=t.node();const p=t.panel({left:745});let safe=true;const samples=[];
   for(const x of [745,580,420,250,10]){p.el.style.left=x+"px";await t.settle(50);const ok=t.safeAgainst([p.el])&&p.keys.every(t.hit);samples.push(ok);safe&&=ok;}
   return {pass:safe&&t.node()===n,detail:{samples,same:n===t.node()}};
 });
 await test("stable-native-layout-no-redundant-host-writes",1000,700,async t=>{
   t.env.render();await t.settle(100);const n=t.node();let mutations=0;const mo=new t.win.MutationObserver(rs=>mutations+=rs.length);mo.observe(n,{attributes:true});for(let i=0;i<5;i++){t.env.render();await t.settle(35);}mo.disconnect();
   return {pass:t.node()===n&&t.visible()&&mutations===0,detail:{mutations,same:t.node()===n}};
 });
 await test("amount-updates-without-remount",1000,700,async t=>{
   t.env.render();await t.settle();const n=t.node();t.env.setAmount(4.25);await t.settle();const v=t.env.root().getElementById("amount").textContent;
   return {pass:n===t.node()&&v==="US$4.2500"&&t.visible(),detail:{value:v,same:n===t.node()}};
 });
 await test("manual-minimize-preserved",1000,700,async t=>{
   t.env.render();await t.settle();const n=t.node();t.env.update({overlayMinimized:true});await t.settle();const root=t.env.root(),a=root.querySelector(".card").classList.contains("minimized"),hidden=root.getElementById("amount").getBoundingClientRect().height===0;t.env.update({overlayMinimized:false});await t.settle();
   return {pass:a&&hidden&&n===t.node()&&t.visible()&&root.getElementById("amount").getBoundingClientRect().height>0,detail:{minimized:a,hidden,restored:t.visible()}};
 });
 await test("privacy-suppression-and-safe-restore",1000,700,async t=>{
   t.env.render();await t.settle();const n=t.node();t.env.privacy({type:"EFFECTIF_SCREENSHOT_PREPARE"});const immediate=!t.visible();const p=t.panel({left:Math.min(750,Math.max(0,t.rect(n).left)),top:8});await t.settle(100);const during=!t.visible();t.env.privacy({type:"EFFECTIF_SCREENSHOT_RESTORE"});await t.settle(100);
   return {pass:immediate&&during&&t.visible()&&t.safeAgainst([p.el])&&p.keys.every(t.hit)&&n===t.node(),detail:{immediate,during,restored:t.visible(),keys:p.keys.filter(t.hit).length}};
 });
 await test("privacy-prepare-before-mount",1000,700,async t=>{
   t.env.privacy({type:"EFFECTIF_SCREENSHOT_PREPARE"});t.env.render();await t.settle(100);const during=!t.visible();t.env.privacy({type:"EFFECTIF_SCREENSHOT_RESTORE"});await t.settle(100);
   return {pass:during&&t.visible(),detail:{during,restored:t.visible()}};
 });
 await test("chart-refresh-bounded",1000,700,async t=>{
   t.env.setPeriod("currentMonth");await t.settle();const start=t.env.charts();for(let i=0;i<8;i++)t.env.render();const after=t.env.charts();
   return {pass:after===start,detail:{start,after}};
 });
 await test("global-off-removes-host",1000,700,async t=>{
   t.env.render();await t.settle();t.env.update({overlaysGlobalEnabled:false});await t.settle();return {pass:!t.node(),detail:{host:!!t.node()}};
 });
 await test("rating-removes-income-and-reminder",1000,700,async t=>{
   t.env.render();t.env.mic();await t.settle();t.env.setRating();await t.settle();return {pass:!t.node()&&!t.node(mid),detail:{income:!!t.node(),mic:!!t.node(mid)}};
 });
 await test("call-end-cleans-placement",1000,700,async t=>{
   t.env.render();t.env.mic();await t.settle();t.env.end();await t.settle();return {pass:!t.node()&&!t.node(mid)&&t.env.idle()===true,detail:{income:!!t.node(),mic:!!t.node(mid),placementDisposed:t.env.idle()}};
 });
}
try{await tests("candidate",spec.candidate);}catch(e){errors.push(String(e.stack||e));}
const counts={};for(const g of ["candidate"]){const rr=results.filter(x=>x.group===g);counts[g]={total:rr.length,pass:rr.filter(x=>x.pass).length,failed:rr.filter(x=>!x.pass).map(x=>x.label)};}
const out={status:errors.length||counts.candidate.total!==20||counts.candidate.pass!==20?"FAIL":"PASS",counts,errors,results,qualification:"Actual packaged rendering, lifecycle and placement functions in real Chromium DOM, native control/keypad geometries synthetic; mocked IPC and earnings. No live site, calls, microphone, recording, provider, or installation."};
window.fixtureResult=out;document.getElementById("result").textContent=JSON.stringify(out);
}
const spec={candidate:load(candidate)};const data=JSON.stringify(spec).replace(/</g,"\\u003c");
const out="<!doctype html><meta charset=utf-8><meta http-equiv='Content-Security-Policy' content=\"default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; frame-src 'self'; connect-src 'none'; media-src 'none'; img-src 'none'\"><title>OVE Dialpad Geometry</title><pre id='result'>PENDING</pre><script>("+run.toString()+")("+data+");</script>";
const geo=path.join(dir,"PRUEBA-GEOMETRIA");fs.mkdirSync(geo);fs.writeFileSync(path.join(geo,"fixture-dinamica.html"),out);
}
const root=process.cwd(), fixtureOnly=process.argv.includes("--fixtures-only");
const dir=fixtureOnly?path.resolve(process.argv[process.argv.indexOf("--fixtures-only")+1]):fs.mkdtempSync(path.join(os.tmpdir(),"si-ove-"));
fs.mkdirSync(dir,{recursive:true});
const startDir=path.join(dir,"PRUEBA-INICIO-MENU");fs.mkdirSync(startDir);
generateStart(root,startDir);generateGeometry(root,dir);
if(!fixtureOnly){
 const mod=process.env.TRA_PLAYWRIGHT_MODULE;assert.ok(mod,"Missing certified Playwright module");
 const {chromium}=await import(pathToFileURL(path.resolve(mod)).href);
 const browser=await chromium.launch({headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
 try{
  const context=await browser.newContext({viewport:{width:1600,height:1000}});
  await context.route("**/*",route=>/^https?:/i.test(route.request().url())?route.abort():route.continue());
  for(const [name,n] of [["PRUEBA-INICIO-MENU",23],["PRUEBA-GEOMETRIA",20]]){
   const page=await context.newPage();await page.goto(pathToFileURL(path.join(dir,name,"fixture-dinamica.html")).href);
   await page.waitForFunction(()=>window.fixtureResult!==undefined,{},{timeout:45000});
   const r=await page.evaluate(()=>window.fixtureResult);
   console.log(JSON.stringify({suite:name,status:r.status,counts:r.counts,failures:r.results.filter(x=>!x.pass)}));
   assert.equal(r.status,"PASS");assert.equal(r.counts.candidate.total,n);assert.equal(r.counts.candidate.pass,n);
   await page.close();
  }
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true});}
 console.log("OVE_INTEGRAL_CHROMIUM=PASS 43/43");
}
