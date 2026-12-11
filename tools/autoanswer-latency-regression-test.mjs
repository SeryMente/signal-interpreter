import fs from 'node:fs';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {performance} from 'node:perf_hooks';
const load=async src=>import('data:text/javascript;base64,'+Buffer.from(src).toString('base64'));
const s=fs.readFileSync('tools/presence-guard-test.mjs','utf8');
const c=fs.readFileSync('tools/presence-connect-test.mjs','utf8');
const H=(await load(s.slice(0,s.indexOf('const h=harness();'))+'\nexport {harness};')).harness;
const C=(await load(c.slice(0,c.indexOf('let h=harness();'))+'\nexport {harness};')).harness;
const tick=()=>new Promise(r=>setImmediate(r));
let cases=[];
async function connect({cold=false,revoke=false,revokeAfterValidation=false,withdraw=false,stall=false}={}){
 let seed=H();seed.setNow(Date.now());await seed.guard.arm(60);
 let g=cold?H({signalPresenceGuard:seed.guard.snapshot()},{...seed.sessionData}):seed;
 g.setNow(Date.now());
 const h=C();h.ctx.presenceState=seed.guard.snapshot();
 const initialPresence={...h.ctx.presenceState};
 h.ctx.chrome.runtime.id='id';
 const content=fs.readFileSync('extension/content.js','utf8');
 const begin=content.indexOf('    if (message && message.type === "SIGNAL_PRESENCE_REVOKED"');
 const end=content.indexOf('     if (message && message.type === "EFFECTIF_SCREENSHOT_PREPARE")',begin);
 assert.ok(begin>=0&&end>begin,'actual revocation handler extraction');
 vm.runInContext('this.receiveRevocation=function(message,sender){'+content.slice(begin,end)+'};',h.ctx);
 let notifications=0;
 g.chrome.tabs.sendMessage=async(tabId,msg,options)=>{
   assert.equal(tabId,g.sender.tab.id);assert.equal(options.frameId,0);
   h.ctx.receiveRevocation(msg,{id:'id'});notifications++;
 };
 const orig=g.chrome.storage.local.set;
 let unblock;const blocked=new Promise(r=>unblock=r);
 let writes=0;
 g.chrome.storage.local.set=async patch=>{
   if(patch.signalPresenceGuard){writes++;if(stall)await blocked;}
   return orig(patch);
 };
 h.ctx.chrome.runtime.sendMessage=async m=>{
   if(m.type==='SIGNAL_PRESENCE_AUTHORIZE'){
      const grant=await g.guard.authorize(m,g.sender);
      assert.equal(grant.ok,true,'eligible initial grant');
      if(revoke)g.guard.disarm('test-revoke-in-transit');
      if(withdraw){h.dialogVisible(false);h.button.isConnected=false;}
      return grant;
   }
   if(m.type==='SIGNAL_PRESENCE_VALIDATE'){
      const valid=await g.message(m,g.sender);
      if(revokeAfterValidation){
        assert.equal(valid.ok,true);
        g.guard.disarm('test-revoke-after-validation');
        // Model a late stale storage event: the request-specific notice still blocks.
        h.ctx.presenceState={...initialPresence};
      }
      return valid;
   }
   if(m.type==='SIGNAL_PRESENCE_RELEASE')return g.guard.releaseAuthorization(m,g.sender);
   throw Error('unexpected message '+m.type);
 };
 let started=performance.now();
 try{
   await Promise.race([h.ctx.run(),new Promise((_,reject)=>setTimeout(()=>reject(Error('authorization stalled')),550))]);
   const ms=performance.now()-started;
   assert.equal(h.clicks(),revoke||revokeAfterValidation||withdraw?0:1,'safe click result');
   if(!revoke&&!revokeAfterValidation&&!withdraw)assert.ok(ms<614,'latency window');
   if(revoke||revokeAfterValidation){assert.equal(g.guard.snapshot().armed,false);assert.equal(notifications,1,'direct revocation delivered');}
   cases.push({cold,revoke,revokeAfterValidation,withdraw,stall,clicks:h.clicks(),ms:Math.round(ms),writes,notifications});
 }finally{unblock();await tick();}
}
await connect({stall:true});
await connect({cold:true,stall:true});
await connect({revoke:true,stall:true});
await connect({revokeAfterValidation:true,stall:true});
await connect({withdraw:true,stall:true});
const g=H();g.setNow(Date.now());await g.guard.arm(60);
const grant=await g.guard.authorize({modality:'OPI',requestId:'lease-validation'},g.sender);
assert.equal(grant.ok,true);
const validate={type:'SIGNAL_PRESENCE_VALIDATE',requestId:'lease-validation',generation:grant.generation,armIdentity:grant.armIdentity};
assert.equal((await g.message(validate,{...g.sender,tab:{id:8,url:g.sender.tab.url}})).ok,false,'other tab cannot validate');
assert.equal((await g.message(validate,g.sender)).ok,true);
assert.equal((await g.message(validate,g.sender)).ok,false,'validation single use');
const g2=H();g2.setNow(Date.now());await g2.guard.arm(60);
const exp=await g2.guard.authorize({modality:'OPI',requestId:'expired'},g2.sender);
g2.setNow(exp.expiresAt+1);
assert.equal((await g2.message({type:'SIGNAL_PRESENCE_VALIDATE',requestId:'expired',generation:exp.generation,armIdentity:exp.armIdentity},g2.sender)).ok,false,'expired grant rejected');

// Reproduce the actual 16:27 window: 379ms browser APIs, 196ms total IPC, 470ms offer.
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const profile='https://app.cloudinterpreter.com/profile/cmu2wuz1v0uwr07adbzb9djfz';
const call='https://app.cloudinterpreter.com/call/synthetic';
async function warm({delays=false}={}){
  const h=H({}, {}, undefined, true);h.setNow(null);await h.guard.arm(60);
  let count=0;
  const measure=fn=>async (...args)=>{count++;if(delays)await sleep(379);return fn(...args)};
  h.chrome.storage.local.get=measure(h.chrome.storage.local.get);
  h.chrome.tabs.query=measure(h.chrome.tabs.query);
  h.chrome.tabs.get=measure(h.chrome.tabs.get);
  const idle=h.chrome.idle.queryState;
  h.chrome.idle.queryState=(s,cb)=>{count++;if(delays)setTimeout(()=>idle(s,cb),379);else idle(s,cb)};
  assert.equal(h.intervals.length,2,'preparation installed only with all revocation channels');
  await h.intervals[1]();
  return {h,count:()=>count};
}
const {h:prepared,count}=await warm({delays:true});
const hContent=C();hContent.ctx.presenceState=prepared.guard.snapshot();
let grantSource,grantAge;
const readsBefore=count();
hContent.ctx.chrome.runtime.sendMessage=async m=>{
  await sleep(49);let result;
  if(m.type==='SIGNAL_PRESENCE_AUTHORIZE'){result=await prepared.guard.authorize(m,prepared.sender);grantSource=result.verificationSource;grantAge=result.preparedAgeMs}
  else if(m.type==='SIGNAL_PRESENCE_VALIDATE')result=await prepared.message(m,prepared.sender);
  else if(m.type==='SIGNAL_PRESENCE_RELEASE')result=await prepared.guard.releaseAuthorization(m,prepared.sender);
  else throw Error('unexpected '+m.type);
  await sleep(49);return result;
};
const windowStart=performance.now();
const closeTimer=setTimeout(()=>{hContent.dialogVisible(false);hContent.button.isConnected=false},470);
try{
  await hContent.ctx.run();
  const elapsed=performance.now()-windowStart;
  assert.equal(hContent.clicks(),1,'realistic incident fixture clicks before withdrawal');
  assert.equal(grantSource,'prepared','uses fresh read-only preflight');
  assert.equal(count(),readsBefore,'no browser read on critical path');
  assert.ok(elapsed<470,'click completes inside measured offer window');
  cases.push({scenario:'realistic-470ms-window',browserDelayMs:379,ipcDelayMs:196,elapsedMs:Math.round(elapsed),preparedAgeMs:grantAge,criticalReads:count()-readsBefore,clicks:1});
}finally{clearTimeout(closeTimer)}
const fresh=await warm();
const p=fresh.h;
const grantPrepared=await p.guard.authorize({modality:'OPI',requestId:'prepared-lease'},p.sender);
assert.equal(grantPrepared.verificationSource,'prepared');
assert.equal((await p.guard.authorize({modality:'OPI',requestId:'concurrent'},p.sender)).error,'authorization-lease-active');
let revokedNotice=null;p.chrome.tabs.sendMessage=async(id,msg)=>{revokedNotice=msg};
p.chrome.tabs.onUpdated.emit(9,{url:call},{id:9,url:call});
assert.equal((await p.message({type:'SIGNAL_PRESENCE_VALIDATE',requestId:'prepared-lease',generation:grantPrepared.generation,armIdentity:grantPrepared.armIdentity},p.sender)).ok,false,'new active call revokes in-flight proof');
assert.equal(revokedNotice?.requestId,'prepared-lease');
assert.equal(revokedNotice?.disarmed,false);
assert.equal((await p.guard.authorize({modality:'OPI',requestId:'another-tab'},{...p.sender,tab:{id:8,url:profile}})).error,'authorization-lease-active','invalidated lease retains exclusivity');
await p.guard.releaseAuthorization({requestId:'prepared-lease'},p.sender);
p.chrome.tabs.query=async()=>[{id:9,url:call}];
assert.equal((await p.guard.authorize({modality:'OPI',requestId:'active-call'},p.sender)).error,'call-already-open');
const stale=await warm();stale.h.setNow(Date.now()+1500);stale.h.chrome.tabs.query=async()=>[{id:9,url:call}];
assert.equal((await stale.h.guard.authorize({modality:'OPI',requestId:'expired-preflight'},stale.h.sender)).error,'call-already-open','expired proof cannot skip live check');
const route=await warm();route.h.chrome.tabs.onUpdated.emit(7,{url:call},{id:7,url:call});route.h.chrome.tabs.get=async()=>({id:7,url:call});
assert.equal((await route.h.guard.authorize({modality:'OPI',requestId:'changed-route'},route.h.sender)).error,'route-changed');
const lock=await warm();lock.h.stateChanged.emit('locked');
assert.equal((await lock.h.guard.authorize({modality:'OPI',requestId:'locked-preflight'},lock.h.sender)).error,'presence-disarmed');
const lab=await warm();await lab.h.chrome.storage.local.set({signalLabLock:true});
assert.equal((await lab.h.guard.authorize({modality:'OPI',requestId:'lab-preflight'},lab.h.sender)).error,'presence-disarmed');
const noProof=await warm();noProof.h.chrome.tabs.onCreated.emit({id:9});noProof.h.chrome.tabs.query=async()=>{throw Error('browser unavailable')};
assert.equal((await noProof.h.guard.authorize({modality:'OPI',requestId:'unavailable-preflight'},noProof.h.sender)).ok,false,'unavailable APIs never use invalidated proof');
const changed=await warm();let finish;changed.h.chrome.tabs.query=()=>new Promise(r=>finish=r);
const refreshing=changed.h.intervals[1]();await tick();
changed.h.chrome.tabs.onUpdated.emit(7,{url:call},{id:7,url:call});
finish([{id:7,url:profile}]);await refreshing;
changed.h.chrome.tabs.query=async()=>[{id:9,url:call}];
assert.equal((await changed.h.guard.authorize({modality:'OPI',requestId:'racing-preflight'},changed.h.sender)).error,'call-already-open','in-flight stale result cannot recreate proof');

console.log(JSON.stringify({result:'PASS',synthetic:true,cases,leaseValidation:'sender, expiry, single-use, invalidation, stale-proof, route, lock, lab, API failure'}));


/* SI-AUTO-EXT-018: use actual packaged availability helpers, no Chrome or real calls. */
{
 const src=fs.readFileSync('extension/content.js','utf8').replace(/\r\n/g,'\n');
 const section=(a,b)=>{const start=src.indexOf(a),end=src.indexOf(b,start+1);assert.ok(start>=0&&end>start);return src.slice(start,end);};
 const helpers=section('  function readAvailabilityState()','  function postAuthorizationRevalidationFailureCodes(')
   +section('  function emitAutoAnswerReadiness(','  function mediaSnapshot(');
 let scans=0,visibleReads=0,writes=0,end=0,status='online',link=null,emitted=[];
 const controls=Array.from({length:1000},(_,i)=>({visible:i%2===0,getAttribute:key=>key==='aria-label'&&i===0?(status==='online'?'You are online':status==='offline'?'You are offline':'Other'):null,textContent:''}));
 const ctx={Array,String,Number,encodeURIComponent,config:{autoAnswerEnabled:true},presenceState:{armed:true,generation:2,armIdentity:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',reason:'explicit-availability'},labSafetyLock:false,
  isAuthorizedProfilePage:()=>true,normalized:s=>String(s).trim(),visibleElement:x=>{visibleReads++;return x.visible},PAGE_FAVICON_MARKER:'si-favicon',
  document:{querySelector:()=>link,querySelectorAll:()=>{scans++;return controls},createElement:()=>{let value='';return {setAttribute(){},getAttribute:k=>k==='href'?value:null,set href(v){writes++;value=v;},get href(){return value;},remove(){link=null;}}},head:{appendChild:x=>link=x}},
  chrome:{runtime:{sendMessage:m=>{if(m.type==='SIGNAL_PRESENCE_END')end++;return Promise.resolve({ok:true});}}},
  answerFlow:{},clickedAttempts:new Set(),incomingAttemptId:null,lastAvailability:'',routeTemplate:()=>'/profile/<ID>',location:{origin:'https://example.invalid',pathname:'/profile/fixture'},RUNTIME_VERSION:'fixture',
  emit:(action,payload)=>emitted.push({action,payload}),setInterval:()=>1,clearInterval(){}};
 vm.createContext(ctx);vm.runInContext(helpers+';this.detect=detectAvailability;this.readiness=autoAnswerReadiness;this.read=readAvailabilityState;',ctx);
 assert.equal(ctx.detect(),'online');assert.equal(scans,1);assert.equal(visibleReads,1,'complete online match avoids unused layout reads');assert.equal(writes,1);
 assert.equal(ctx.detect(),'online');assert.equal(scans,2);assert.equal(writes,1,'unchanged favicon is not written again');
 assert.equal(emitted.filter(e=>e.action==='AUTO_ANSWER_READINESS').length,2,'readiness evidence retained');
 assert.equal(emitted.filter(e=>e.action==='AVAILABILITY_STATE').length,1,'state transitions retained');
 status='offline';const beforeOffline=visibleReads;assert.equal(ctx.detect(),'offline');assert.equal(visibleReads-beforeOffline,639,'offline still examines the entire bounded visible set');assert.equal(end,1);assert.equal(writes,2);
 assert.equal(ctx.readiness().ready,false,'fresh offline check blocks');assert.equal(scans,4);
 status='unknown';assert.equal(ctx.readiness().ready,false,'unknown remains fail closed');
 status='online';ctx.presenceState.armed=false;assert.equal(ctx.readiness().ready,false,'presence remains required');
 ctx.presenceState.armed=true;ctx.labSafetyLock=true;assert.equal(ctx.readiness().ready,false,'lab lock remains required');
 ctx.labSafetyLock=false;ctx.config.autoAnswerEnabled=false;assert.equal(ctx.readiness().ready,false,'disabled remains required');
 ctx.config.autoAnswerEnabled=true;assert.equal(ctx.readiness().ready,true);
 // New observation always reads the current DOM; no cached status crosses an await.
 status='offline';assert.equal(ctx.readiness().ready,false);
 const hot=section('  async function autoAnswer() {','  function emitAutoAnswerReadiness(');
 assert.ok(!hot.includes('syncPageFavicon('),'no cosmetic scan in the acceptance path');
 assert.equal((hot.match(/\bautoAnswerReadiness\(\)/g)||[]).length,2,'fresh checks on both sides of authorization');
 assert.ok(hot.includes('SIGNAL_PRESENCE_AUTHORIZE')&&hot.includes('SIGNAL_PRESENCE_VALIDATE'));
 const obs=section('    observer = new MutationObserver(function (records) {','    observer.observe(document.documentElement,');
 assert.ok(obs.indexOf('trackRoute("mutation")')<obs.indexOf('autoAnswer("mutation")'));
 assert.ok(obs.indexOf('autoAnswer("mutation")')<obs.indexOf('detectAvailability()'));
 assert.ok(obs.indexOf('autoAnswer("mutation")')<obs.indexOf('mapScreen("mutation")'));
 assert.ok(!obs.includes('syncPageFavicon()'));
 console.log('P0_LIGHTWEIGHT=PASS (bounded equivalent scan, single observation, unchanged favicon, offline/unknown/guard transitions, fresh checks, priority)');
}


/* EXT-018 follow-up: differential stable-DOM proof against the prior exact algorithm. */
{
 const src=fs.readFileSync('extension/content.js','utf8').replace(/\r\n/g,'\n');
 const cut=(a,b)=>{const i=src.indexOf(a),j=src.indexOf(b,i+1);assert.ok(i>=0&&j>i);return src.slice(i,j);};
 const actual=cut('  function readAvailabilityState() {','  function syncPageFavicon(');
 const currentButton=cut('    var button = Array.from(incomingDialog.querySelectorAll','    var signature = modality');
 const normalize=v=>String(v||'').replace(/\s+/g,' ').trim();
 const oldRead=(elements,visible)=>{const controls=[];for(let i=0;i<elements.length&&controls.length<320;i++)if(visible(elements[i]))controls.push(elements[i]);const text=controls.map(e=>normalize([e.getAttribute('aria-label')||'',e.getAttribute('title')||'',e.getAttribute('data-testid')||'',e.textContent||''].join(' '))).filter(Boolean).join(' ');
  if(/(?:click to go offline|you are online|go offline|status[:\s]+online|online status)/i.test(text))return 'online';if(/(?:click to go online|you are offline|go online|status[:\s]+offline|offline status)/i.test(text))return 'offline';return 'unknown';};
 const el=(label,visible=true,title='',testid='',text='')=>({visible,textContent:text,getAttribute:k=>({'aria-label':label,title,'data-testid':testid})[k]??null});
 let list=[],layout=0;const ctx={Array,normalized:normalize,document:{querySelectorAll:()=>list},visibleElement:e=>{layout++;return e.visible;},incomingDialog:{querySelectorAll:()=>list}};
 vm.createContext(ctx);vm.runInContext(actual+';this.read=readAvailabilityState;',ctx);
 const choose=new vm.Script(currentButton+';this.selection=button;');
 let count=0,buttons=0;
 function check(elements){list=elements;layout=0;const ref=oldRead(list, e=>e.visible);const result=ctx.read();assert.equal(result,ref,'stable DOM availability equivalence case '+count);count++;return {result,layout};}
 const blank=()=>el('other');const blanks=n=>Array.from({length:n},blank);
 assert.deepEqual(check([el('You are online'),...blanks(9999)]),{result:'online',layout:1});
 assert.deepEqual(check([...blanks(319),el('You are online'),el('offline status')]),{result:'online',layout:320});
 assert.deepEqual(check([...blanks(320),el('You are online')]),{result:'unknown',layout:320});
 assert.equal(check([el('You are offline'),el('Go offline')]).result,'online','original online precedence preserved');
 assert.equal(check([el('You are'),el('online')]).result,'online','cross-control positive phrase retained');
 assert.equal(check([el('status:'),el(''),el('offline')]).result,'offline','cross-control negative phrase retained');
 assert.equal(check([el('You are online',false),el('You are offline')]).result,'offline');
 assert.equal(check([el('You are offline',false),el('unknown')]).result,'unknown');
 assert.equal(check([el('',true,'status:', 'online','')]).result,'online');
 let seed=20261208;const rand=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n;};
 const phrases=['','other','status:','online','offline','Click to go','go offline','go online','You are','online status','offline status','  YOU   ARE ONLINE  ','hidden','status','\tOnline','Status : OFFLINE'];
 for(let k=0;k<512;k++){const n=rand(801);const controls=Array.from({length:n},()=>el(phrases[rand(phrases.length)],rand(5)!==0,phrases[rand(phrases.length)],'',phrases[rand(phrases.length)]));check(controls);}
 function compareButtons(elements){list=elements;layout=0;const ref=list.filter(e=>e.visible).find(e=>/^Connect$/i.test(normalize(e.getAttribute('aria-label')||e.textContent||'')))||null;choose.runInContext(ctx);assert.equal(ctx.selection,ref);buttons++;return layout;}
 assert.equal(compareButtons([el('Connect'),...blanks(9999)]),1);
 assert.equal(compareButtons([...blanks(9999),el('Connect')]),1);
 assert.equal(compareButtons(blanks(10000)),0);
 const hidden=el('Connect',false),first=el(' Connect '),second=el('Connect');first.disabled=true;
 assert.equal(compareButtons([hidden,first,second]),2);assert.equal(ctx.selection,first,'disabled first visible match must not be replaced');
 assert.equal(compareButtons([el('Other',true,'','', 'Connect'),el('',true,'','','CONNECT')]),1);
 for(let k=0;k<256;k++){const n=rand(301);compareButtons(Array.from({length:n},()=>el(['Connect',' CONNECT ','Other','', 'Disconnect'][rand(5)],rand(3)!==0,'','',rand(2)?'Connect':'Other')));}
 console.log(JSON.stringify({result:'P0_EARLY_EXIT_PASS',availabilityCases:count,buttonCases:buttons,layoutReadsFirstOnline10000:1,layoutReadsLastConnect10000:1,layoutReadsNoConnect10000:0,guardsUnchanged:true,synthetic:true}));
}


/* SI-AUTO-EXT-017: route-notice regression. Test the actual packaged functions. */
{
 const source=fs.readFileSync('extension/background.js','utf8');
 const section=source.slice(source.indexOf('function installIncomingRouteNotice(api, dependencies)'),source.indexOf('  installIncomingRouteNotice(chrome,{'));
 assert.ok(section.startsWith('function installIncomingRouteNotice') && section.length>1000);
 const context=vm.createContext({URL,Date,console,setTimeout:()=>0,clearTimeout:()=>{}});
 vm.runInContext(section+';this.install=installIncomingRouteNotice;',context);
 const evt=()=>({handlers:[],addListener(fn){this.handlers.push(fn)},emit(...a){this.handlers.forEach(f=>f(...a))}});
 const url='https://app.cloudinterpreter.com/call/';
 const state={};
 let clock=1000,seq=0,perm=true, restricted=new Set();
 let tabs=new Map([[7,{id:7,windowId:4,url:url+'A',active:false}],[9,{id:9,windowId:1,url:'https://example.com',active:true}]]);
 let injected=[],created=[],cleared=[],activated=[],focused=[],voice=[];
 const make=()=>({
  runtime:{id:'ext',getURL:p=>'chrome-extension://ext/'+p,onMessage:evt()},
  storage:{session:{get:async k=>({[k]:state[k]}),set:async v=>Object.assign(state,JSON.parse(JSON.stringify(v)))}},
  tabs:{onUpdated:evt(),onActivated:evt(),get:async id=>tabs.get(id),query:async()=>[...tabs.values()].filter(t=>t.active),
    update:async(id,opt)=>{assert.deepEqual(JSON.parse(JSON.stringify(opt)),{active:true});activated.push(id);return tabs.get(id)}},
  windows:{onFocusChanged:evt(),update:async(id,opt)=>{assert.deepEqual(JSON.parse(JSON.stringify(opt)),{focused:true});focused.push(id)}},
  scripting:{executeScript:async spec=>{if(restricted.has(spec.target.tabId))throw Error('restricted');injected.push(spec);return [{result:true}]}},
  permissions:{contains:async()=>perm,onAdded:evt()},
  notifications:{onClicked:evt(),create:async(id,o)=>{assert.equal(o.silent,true);created.push({id,o})},clear:async id=>cleared.push(id)}
 });
 const deps={now:()=>clock,uuid:()=>('token-'+(++seq)),iconPath:'extension/icons/icon128.png',privateVoice:async n=>voice.push(n),report:()=>{}};
 let a=make(), n=context.install(a,deps);
 const wait=()=>new Promise(r=>setImmediate(r));
 assert.equal(n.routeId(url+'A'),'A');
 for(const bad of ['https://app.cloudinterpreter.com/profile/A','https://app.cloudinterpreter.com/call/A/rating','https://example.com/call/A','http://app.cloudinterpreter.com/call/A','https://app.cloudinterpreter.com/call/'])assert.equal(n.routeId(bad),null);
 assert.equal(await n.activate(7,{status:'complete'}),false,'status-only must not announce');
 assert.equal(await n.activate(7,{url:url+'WRONG'}),false,'stale route');
 assert.equal(await n.activate(7,{url:url+'A'}),true);await wait();
 assert.equal(injected.length,1);assert.equal(injected[0].target.tabId,9);
 assert.equal(voice.length,1);assert.equal(activated.length,0);assert.equal(focused.length,0);
 assert.equal(await n.activate(7,{url:url+'A'}),false,'duplicate');
 const overlayFn=injected[0].func.toString();
 const nodes=[],animations=[],messages=[];
 class FakeNode {
  constructor(tag){this.tagName=tag.toUpperCase();this.isConnected=false;this.children=[];this.handlers={};this.styles={};this.style={setProperty:(k,v)=>{this.styles[k]=v}};this.clientWidth=1366;this.clientHeight=768;nodes.push(this)}
  contains(n){return n===this||this.children.some(c=>c.contains(n))}
  getBoundingClientRect(){const left=parseFloat(this.styles.left)||1038,top=parseFloat(this.styles.top)||18;return {left,top,right:left+310,bottom:top+72,width:310,height:72}}
  setAttribute(){} attachShadow(){this.shadow=new FakeNode('shadow');return this.shadow}
  append(...items){for(const i of items){this.children.push(i);i.isConnected=true}}
  remove(){this.isConnected=false}
  addEventListener(k,cb){this.handlers[k]=cb}
  animate(frames,opts){animations.push({frames,opts})}
 }
 const noop=()=>{};const win={addEventListener:noop,removeEventListener:noop,visualViewport:null};
 const doc={documentElement:new FakeNode('html'),fullscreenElement:null,createElement:t=>new FakeNode(t),getElementById:()=>null,querySelectorAll:()=>[],addEventListener:noop,removeEventListener:noop};
 const geometry={window:win,location:{origin:"https://fixture.invalid"},requestAnimationFrame:()=>1,cancelAnimationFrame:noop,clearTimeout:noop,getComputedStyle:()=>({display:"block",visibility:"visible"})};
 const dom=vm.createContext({...geometry,Date:{now:()=>clock},document:doc,matchMedia:()=>({matches:false}),setTimeout:()=>0,chrome:{runtime:{sendMessage:async m=>messages.push(m)}}});
 assert.equal(vm.runInContext('('+overlayFn+')("notice-1",11000)',dom),true);
 assert.equal(animations.length,2);assert.match(animations[0].frames[0].transform,/translateX/);assert.equal(animations[0].opts.duration,300);
 assert.match(animations[1].frames[1].transform,/scale/);
 const button=nodes.find(x=>x.tagName==='BUTTON');
 button.handlers.click({isTrusted:false});assert.equal(messages.length,0);
 button.handlers.click({isTrusted:true,preventDefault(){},stopPropagation(){}});await wait();
 assert.equal(messages.length,1);assert.equal(messages[0].token,'notice-1');
 assert.equal(vm.runInContext('('+overlayFn+')("notice-1",11000)',dom),false,'dismissed notice is not redrawn');
 const reduced=vm.createContext({...geometry,Date:{now:()=>clock},document:doc,matchMedia:()=>({matches:true}),setTimeout:()=>0,chrome:{runtime:{sendMessage:async()=>{}}}});
 const priorAnim=animations.length;assert.equal(vm.runInContext('('+overlayFn+')("notice-r",11000)',reduced),true);assert.equal(animations.length,priorAnim);
 // A service worker restart shares the session storage and must not repeat voice.
 a=make();n=context.install(a,deps);assert.equal(await n.activate(7,{url:url+'A'}),false);await wait();assert.equal(voice.length,1);
 const notice=(await n.read()).active;assert.equal(await n.focus('wrong-token'),false);
 // Move the original tab into another window before click. The tab ID is authoritative.
 tabs.get(7).windowId=22;assert.equal(await n.focus(notice.token),true);
 assert.deepEqual(activated,[7]);assert.deepEqual(focused,[22]);assert.equal(await n.focus(notice.token),false);
 // Restricted page: silent native fallback, click focuses only the existing tab.
 restricted.add(9);tabs.get(7).url=url+'B';clock=2000;
 a.tabs.onUpdated.emit(7,{url:url+'B'});await wait();await wait();
 assert.equal(created.length,1);assert.equal(created[0].o.silent,true);
 const nativeId=created[0].id; a.notifications.onClicked.emit(nativeId);await wait();await wait();
 assert.deepEqual(activated,[7,7]);assert.deepEqual(focused,[22,22]);
 // Permission denial remains quiet; stale tab and expired token must not focus.
 perm=false;tabs.get(7).url=url+'C';clock=3000;
 assert.equal(await n.activate(7,{url:url+'C'}),true);await wait();assert.equal(created.length,1);
 const c=(await n.read()).active;tabs.get(7).url='https://app.cloudinterpreter.com/profile/A';
 assert.equal(await n.focus(c.token),false);
 tabs.get(7).url=url+'D';clock=4000;assert.equal(await n.activate(7,{url:url+'D'}),true);await wait();
 const late=(await n.read()).active;clock=15000;assert.equal(await n.focus(late.token),false);
 // No APIs for creation/navigation exist in the harness, and none were invoked.
 assert.deepEqual(activated,[7,7]);
 // Late visual unavailability uses only the existing silent native fallback.
 perm=true;restricted.clear();tabs.get(7).url=url+'E';clock=16000;
 assert.equal(await n.activate(7,{url:url+'E'}),true);await wait();
 const eNotice=(await n.read()).active, beforeFallback=created.length, beforeFocus=focused.length, beforeVoice=voice.length;
 const listener=a.runtime.onMessage.handlers[0];
 const fallback=(token,sender={id:'ext',tab:{id:9}})=>new Promise(resolve=>{
   const admitted=listener({type:'SIGNAL_INCOMING_ROUTE_NOTICE_VISUAL_UNAVAILABLE',token},sender,resolve);
   if(!admitted)resolve({ok:false,rejected:true});
 });
 assert.equal((await fallback(eNotice.token,{id:'other',tab:{id:9}})).ok,false);
 assert.equal((await fallback('wrong-token')).ok,false);
 assert.equal((await fallback(eNotice.token)).ok,true);
 assert.equal(created.length,beforeFallback+1);assert.equal(created.at(-1).o.silent,true);
 assert.equal((await fallback(eNotice.token)).ok,true);assert.equal(created.length,beforeFallback+1);
 assert.equal(focused.length,beforeFocus);assert.equal(voice.length,beforeVoice);
 perm=false;tabs.get(7).url=url+'F';clock=17000;assert.equal(await n.activate(7,{url:url+'F'}),true);await wait();
 const fNotice=(await n.read()).active;assert.equal((await fallback(fNotice.token)).ok,false);
 assert.equal(created.length,beforeFallback+1);
 perm=true;tabs.get(7).url='https://app.cloudinterpreter.com/profile/A';
 assert.equal((await fallback(fNotice.token)).ok,false);assert.equal(created.length,beforeFallback+1);
 console.log('LATE_VISUAL_FALLBACK=PASS (wrong sender/token, silent dedupe, no focus/voice, denied permission, stale route)');
 const manifest=JSON.parse(fs.readFileSync('manifest.json','utf8'));
 assert.ok(manifest.optional_permissions.includes('notifications'));
 assert.ok(!manifest.permissions.includes('notifications'),'no mandatory warning permission');
 console.log('INCOMING_ROUTE_NOTICE=PASS (route, dedupe, restart, animation, reduced motion, trusted click, moved window, stale/expired tab, silent fallback)');
 const off=fs.readFileSync('extension/offscreen.js','utf8');
 const privateSource=off.slice(off.indexOf('// SI_PRIVATE_INCOMING_VOICE_BEGIN'),off.indexOf('// SI_PRIVATE_INCOMING_VOICE_END'));
 assert.ok(privateSource.includes('setSinkId') && !privateSource.includes('getUserMedia'));
 const voiceMatch=off.match(/const SI_PRIVATE_VOICE_WAV="data:audio\/wav;base64,([^"]+)";/);
 assert.ok(voiceMatch);
 const {createHash}=await import('node:crypto');
 assert.equal(createHash('sha256').update(Buffer.from(voiceMatch[1],'base64')).digest('hex'),'0df933ae49db851b45166ac757149d789e376fc16409efb79927486f3f4f035f');
 const audioCtx=vm.createContext({Date,setTimeout:()=>1,clearTimeout:()=>{}});
 vm.runInContext(privateSource+';this.play=playPrivateIncomingVoice;',audioCtx);
 const proof={schema:'si-private-audio-proof/v1',operatorAccepted:true,privateEndpoint:true,digitalIsolationPassed:true,acousticIsolationPassed:true,unplugIsolationPassed:true,captureScopeVerified:true,hardwareFailClosedPassed:true,sinkId:'headset-only',topologyFingerprint:'fp',evidenceRef:'synthetic',validUntil:9000};
 const fixture=(p,opts={})=>{
   let plays=0,pauses=0,change=()=>{},proofChange=()=>{},handlers={},srcWrites=0;
   const audio={sinkId:'',setSinkId:async function(id){if(opts.deny)throw Error('denied');this.sinkId=opts.wrong?'default':id;if(opts.change)change()},
     set src(v){srcWrites++;},addEventListener:(k,f)=>handlers[k]=f,play:async()=>{plays++;if(opts.revoke)proofChange();else handlers.ended()},pause:()=>{pauses++},removeAttribute(){},load(){}};
   const args={now:()=>1000,storage:{get:async()=>({signalIncomingPrivateAudioProof:p})},
     media:{enumerateDevices:async()=>opts.absent?[]:[{kind:'audiooutput',deviceId:'headset-only',groupId:'x'}],addEventListener:(k,cb)=>change=cb,removeEventListener(){}},
     makeAudio:()=>audio,voiceSource:'data:audio/wav;base64,SYNTHETIC',digest:async()=>opts.topology?'bad':'fp',subscribeProof:fn=>{proofChange=fn;return()=>{}}};
   return {args,plays:()=>plays,pauses:()=>pauses,srcWrites:()=>srcWrites};
 };
 for(const p of [null,{...proof,sinkId:'default'},{...proof,acousticIsolationPassed:false},{...proof,hardwareFailClosedPassed:false},{...proof,validUntil:1000}]){
   const m=fixture(p);assert.equal(await audioCtx.play(2000,m.args),false);assert.equal(m.plays(),0);assert.equal(m.srcWrites(),0);
 }
 for(const opt of [{absent:true},{deny:true},{wrong:true},{change:true},{topology:true}]){
   const m=fixture(proof,opt);assert.equal(await audioCtx.play(2000,m.args),false);assert.equal(m.plays(),0);assert.equal(m.srcWrites(),0);
 }
 const ok=fixture(proof);assert.equal(await audioCtx.play(2000,ok.args),true);assert.equal(ok.plays(),1);assert.equal(ok.srcWrites(),1);
 const revoked=fixture(proof,{revoke:true});assert.equal(await audioCtx.play(2000,revoked.args),false);assert.ok(revoked.pauses()>0);
 console.log('PRIVATE_FEMALE_VOICE=PASS (asset hash, fail-closed proof, endpoint, topology, revocation; synthetic only)');
}


/* EXT-017 C06: pending native fallback must not serialize future notice claims. */
{
 const bg=fs.readFileSync('extension/background.js','utf8');
 const section=bg.slice(bg.indexOf('function installIncomingRouteNotice(api, dependencies)'),bg.indexOf('  installIncomingRouteNotice(chrome,{'));
 const ctx=vm.createContext({URL,Date,setTimeout:()=>1,clearTimeout:()=>{}});
 vm.runInContext(section+';this.install=installIncomingRouteNotice;',ctx);
 const evt=()=>({handlers:[],addListener(fn){this.handlers.push(fn)}});
 const route='https://app.cloudinterpreter.com/call/';
 const tabs=new Map([[7,{id:7,active:false,url:route+'fixture-a'}],[8,{id:8,active:false,url:route+'fixture-b'}],[9,{id:9,active:true,url:'https://fixture.invalid/'}]]);
 let clock=1000,seq=0,stored={},creates=[],clears=[],voices=[],releases=[],entered;
 let blocked=new Promise(r=>entered=r);
 const api={runtime:{id:'fixture-extension',onMessage:evt(),getURL:p=>p},storage:{session:{get:async k=>({[k]:stored[k]}),set:async v=>Object.assign(stored,JSON.parse(JSON.stringify(v)))}},
 tabs:{onUpdated:evt(),onActivated:evt(),get:async id=>tabs.get(id),query:async()=>[tabs.get(9)],update:async id=>tabs.get(id)},windows:{onFocusChanged:evt(),update:async()=>{}},
 scripting:{executeScript:async()=>[{result:true}]},permissions:{contains:async()=>true,onAdded:evt()},
 notifications:{onClicked:evt(),create:async(id,opts)=>{assert.equal(opts.silent,true);creates.push(id);await new Promise(r=>{releases.push(r);entered()})},clear:async id=>{clears.push(id);return true}}};
 const n=ctx.install(api,{now:()=>clock,uuid:()=>('notice-'+(++seq)),iconPath:'fixture.png',privateVoice:async v=>voices.push(v.callId)});
 const message=token=>new Promise(resolve=>{assert.equal(api.runtime.onMessage.handlers[0]({type:'SIGNAL_INCOMING_ROUTE_NOTICE_VISUAL_UNAVAILABLE',token},{id:api.runtime.id,tab:{id:9}},resolve),true)});
 const flush=async()=>{for(let i=0;i<12;i++)await new Promise(r=>setImmediate(r))};
 assert.equal(await n.activate(7,{url:route+'fixture-a'}),true);const a=(await n.read()).active;
 const pending=message(a.token);await blocked;
 let duplicateSettled=false,nextSettled=false;
 const duplicate=message(a.token).then(v=>{duplicateSettled=true;return v});
 clock=2000;
 const incoming=n.activate(8,{url:route+'fixture-b'}).then(v=>{nextSettled=true;return v});
 try {
  await flush();assert.equal(duplicateSettled,true,'pending duplicate may not claim delivery');
  assert.equal((await duplicate).ok,false);assert.equal(creates.length,1);
  assert.equal(nextSettled,true,'next notice claim must not wait for OS fallback');
  assert.equal((await n.read()).active.callId,'fixture-b');assert.deepEqual(voices,['fixture-a','fixture-b']);
 }finally{releases.shift()();}
 assert.equal(await incoming,true);assert.equal((await pending).ok,false,'superseded fallback must not report delivery');
 assert.ok(clears.includes('si-incoming-'+a.token),'late stale result cleared');
 const b=(await n.read()).active;blocked=new Promise(r=>entered=r);
 const fresh=message(b.token);await blocked;releases.shift()();assert.equal((await fresh).ok,true);
 assert.equal((await message(b.token)).ok,true);assert.equal(creates.length,2);
 tabs.get(8).url=route+'fixture-c';clock=3000;assert.equal(await n.activate(8,{url:route+'fixture-c'}),true);
 const c=(await n.read()).active;blocked=new Promise(r=>entered=r);const expiring=message(c.token);await blocked;
 clock=c.expiresAt;releases.shift()();assert.equal((await expiring).ok,false);assert.ok(clears.includes('si-incoming-'+c.token));
 assert.equal((await message(c.token)).ok,false);assert.equal(creates.length,3);
 console.log('EXT017_C06_FALLBACK_CONCURRENCY=PASS (pending duplicate, nonblocking next claim, stale completion, valid dedupe, expiry)');
}

/* AC post-.63: generation, browser-owned sender identity, document pin, and diagnostic independence. */
{
 const other='https://app.cloudinterpreter.com/profile/fixture-not-authorized';
 const docB='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
 const requestId='cccccccc-cccc-4ccc-8ccc-cccccccccccc',attemptId='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
 const m=(h,over={})=>({type:'SIGNAL_PRESENCE_AUTHORIZE',modality:'OPI',requestId,attemptId,generation:h.guard.snapshot().generation,armIdentity:h.guard.snapshot().armIdentity,...over});
 const create=async()=>{const h=H({}, {}, undefined, true);h.setNow(null);await h.guard.arm(60);return h;};
 let checks=0;
 const ok=(a,b,name)=>{assert.equal(a,b,name);checks++;};
 const h0=await create(),oldGen=h0.guard.snapshot().generation;
 await h0.guard.arm(60);
 const oldEnd=await h0.message({type:'SIGNAL_PRESENCE_END',generation:oldGen,armIdentity:h0.guard.snapshot().armIdentity},h0.sender);
 ok(oldEnd.error,'stale-offline-observation','old offline message');ok(h0.guard.snapshot().armed,true,'new arm retained');
 ok((await h0.rawGuard.authorize(m(h0,{generation:oldGen}),h0.sender)).error,'authorization-generation-mismatch','old request');
 const missing=m(h0);delete missing.generation;
 ok((await h0.rawGuard.authorize(missing,h0.sender)).error,'authorization-generation-mismatch','missing request generation');
 ok((await h0.message({type:'SIGNAL_PRESENCE_END'},h0.sender)).error,'stale-offline-observation','missing end generation');
 ok((await h0.message({type:'SIGNAL_PRESENCE_END',generation:h0.guard.snapshot().generation,armIdentity:h0.guard.snapshot().armIdentity},h0.sender)).ok,true,'current explicit session end');
 ok(h0.guard.snapshot().armed,false,'current end still disarms');
 const cases=[
  ['sender-snapshot-stale',h=>({...h.sender,url:other}),true],
  ['tab-snapshot-stale',h=>({...h.sender,tab:{...h.sender.tab,url:other}}),true],
  ['both-stale',h=>({...h.sender,url:other,tab:{...h.sender.tab,url:other}}),false],
  ['foreign',h=>({...h.sender,url:'https://fixture.invalid/'}),false],
  ['frame',h=>({...h.sender,frameId:1}),false],
  ['runtime',h=>({...h.sender,id:'wrong'}),false],
  ['document-missing',h=>({...h.sender,documentId:undefined}),false],
  ['document-cached',h=>({...h.sender,documentLifecycle:'cached'}),false],
  ['pending-call',h=>({...h.sender,tab:{...h.sender.tab,pendingUrl:'https://app.cloudinterpreter.com/call/fixture'}}),false],
  ['discarded',h=>({...h.sender,tab:{...h.sender.tab,discarded:true}}),false],
  ['frozen',h=>({...h.sender,tab:{...h.sender.tab,frozen:true}}),false]
 ];
 for(const [name,make,allow] of cases){
  const h=await create();let calls=0;
  h.chrome.scripting={executeScript:async opts=>{calls++;assert.deepEqual(Array.from(opts.target.documentIds),[h.sender.documentId]);assert.equal(opts.target.tabId,h.sender.tab.id);assert.equal(opts.world,'ISOLATED');return [{frameId:0,documentId:h.sender.documentId,result:true}]}};
  const sender=make(h),r=await h.message(m(h),sender);ok(r.ok,allow,name);
  if(allow){ok(r.documentProof,'PINNED_RECOVERY',name+' proof');ok(calls,1,name+' pin');
    const v=await h.message({type:'SIGNAL_PRESENCE_VALIDATE',requestId,attemptId,generation:r.generation,armIdentity:r.armIdentity},sender);ok(v.ok,true,name+' validation');ok(calls,2,name+' second pin');}
  else{ok(calls,0,name+' must not probe');ok(r.authorizationDiagnostic.routeFacts.exact,false,name+' diagnostics');}
 }
 for(const [name,mode] of [['wrong-document','document'],['wrong-frame','frame'],['wrong-route','route'],['replaced-tab','tab'],['no-API','api'],['deadline','hang'],['navigation-race','race']]){
  const h=await create();let release;
  h.chrome.scripting={executeScript:async()=>{if(mode==='hang')return new Promise(r=>release=r);if(mode==='race'){h.chrome.tabs.onUpdated.emit(7,{status:'loading'},{id:7,url:h.sender.url});}return [{frameId:mode==='frame'?1:0,documentId:mode==='document'?docB:h.sender.documentId,result:mode!=='route'}]}};
  if(mode==='tab')h.chrome.tabs.get=async id=>({id,url:other});
  if(mode==='api')delete h.chrome.scripting;
  const sender={...h.sender,url:other};const r=await h.message(m(h),sender);ok(r.ok,false,name);if(release)release([{frameId:0,documentId:h.sender.documentId,result:true}]);
 }
 const h=await create();let probes=0;h.chrome.scripting={executeScript:async()=>{probes++;throw Error('unexpected injection')}};
 const r=await h.message(m(h),h.sender);ok(r.ok,true,'exact sender');ok(probes,0,'no extra scripting on exact path');
 ok((await h.message({type:'SIGNAL_PRESENCE_VALIDATE',requestId,attemptId,generation:r.generation,armIdentity:r.armIdentity},{...h.sender,documentId:docB})).ok,false,'different document cannot validate');
 ok((await h.message({type:'SIGNAL_PRESENCE_RELEASE',requestId},{...h.sender,documentId:docB})).ok,false,'different profile document cannot release');
 ok((await h.message({type:'SIGNAL_PRESENCE_VALIDATE',requestId,attemptId,generation:r.generation,armIdentity:r.armIdentity},h.sender)).ok,true,'exact document validates');
 ok((await h.message({type:'SIGNAL_PRESENCE_VALIDATE',requestId,attemptId,generation:r.generation,armIdentity:r.armIdentity},h.sender)).ok,false,'single use');
 const d=await create();let unblock,entered=false;const set=d.chrome.storage.local.set;
 d.chrome.storage.local.set=async patch=>{if(patch.signalAutoAnswerDiagnosticsV1){entered=true;await new Promise(r=>unblock=r);}return set(patch)};
 const bad=await d.message(m(d,{requestId:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'}),{...d.sender,frameId:1});
 ok(bad.error,'sender-not-authorized','diagnostic denial');ok(bad.authorizationDiagnostic.routeFacts.topFrame,false,'individual predicate');
 await tick();ok(entered,true,'diagnostic write pending');
 try{const good=await Promise.race([d.message(m(d),d.sender),new Promise((_,reject)=>setTimeout(()=>reject(Error('diagnostics blocked grant')),250))]);ok(good.ok,true,'grant independent of stalled diagnostic');}
 finally{unblock();await tick();}
 ok(d.data.signalAutoAnswerDiagnosticsV1.entries.at(-1).routeFacts.topFrame,false,'diagnostic persisted');
 const v=await create();ok((await v.message(m(v,{modality:'VRI'}),v.sender)).error,'modality-not-eligible','VRI remains excluded');
 console.log('AC_POST063='+JSON.stringify({status:'PASS',checks,synthetic:true,realAcceptance:false}));
}

/* C02: same-generation ABA after worker restart, exact release of recovered document. */
{
 const m=(h,id,over={})=>({type:'SIGNAL_PRESENCE_AUTHORIZE',modality:'OPI',requestId:id,attemptId:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',generation:h.guard.snapshot().generation,armIdentity:h.guard.snapshot().armIdentity,...over});
 const first=H(),second=H();await first.guard.arm(60);await second.guard.arm(60);
 assert.equal(first.guard.snapshot().generation,second.guard.snapshot().generation,'worker generation may repeat');
 assert.notEqual(first.guard.snapshot().armIdentity,second.guard.snapshot().armIdentity,'explicit arm identity never reused');
 const stale={generation:first.guard.snapshot().generation,armIdentity:first.guard.snapshot().armIdentity};
 assert.equal((await second.message({type:'SIGNAL_PRESENCE_END',...stale},second.sender)).error,'stale-offline-observation');
 assert.equal(second.guard.snapshot().armed,true);
 assert.equal((await second.rawGuard.authorize(m(second,'aba',stale),second.sender)).error,'authorization-generation-mismatch');
 const restarted=H({},first.sessionData);await restarted.message({type:'SIGNAL_PRESENCE_STATUS'},restarted.popupSender);
 assert.equal(restarted.guard.snapshot().armIdentity,first.guard.snapshot().armIdentity,'same explicitly armed browser session restores identity');
 const d=H({}, {}, undefined, true);d.setNow(null);await d.guard.arm(60);
 const sender={...d.sender,url:'https://app.cloudinterpreter.com/profile/old-fixture'};
 d.chrome.scripting={executeScript:async()=>[{documentId:d.sender.documentId,frameId:0,result:true}]};
 const grant=await d.message(m(d,'release-recovered'),sender);assert.equal(grant.ok,true);
 const rel=await d.message({type:'SIGNAL_PRESENCE_RELEASE',requestId:'release-recovered'},sender);
 assert.equal(rel.released,true,'same recovered document may release its own reservation');
 assert.equal((await d.message(m(d,'next'),d.sender)).ok,true,'next request not held until expiry');
 const race=H({}, {}, undefined, true);race.setNow(null);await race.guard.arm(60);let unblock;
 race.chrome.scripting={executeScript:()=>new Promise(r=>unblock=r)};
 const staleSender={...race.sender,url:'https://app.cloudinterpreter.com/profile/old-fixture'};
 const req=m(race,'cancel-in-flight'),pending=race.message(req,staleSender);
 for(let i=0;i<10&&!unblock;i++)await tick();assert.equal(typeof unblock,'function');
 const cancel={type:'SIGNAL_PRESENCE_RELEASE',requestId:req.requestId,cancelBeforeClick:true,generation:req.generation,armIdentity:req.armIdentity};
 try{
  assert.equal((await race.message(cancel,{...staleSender,documentId:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'})).ok,false,'unrelated document cannot cancel');
  assert.equal((await race.message(cancel,staleSender)).cancelled,true,'same in-flight document cancels without waiting for proof');
 }finally{unblock([{documentId:race.sender.documentId,frameId:0,result:true}]);}
 assert.equal((await pending).ok,false,'cancelled late grant never becomes a lease');
 assert.equal((await race.message(m(race,'next-after-cancel'),race.sender)).ok,true);
 console.log('AC_POST063_C02=PASS (ABA, session restore, own-document release, in-flight cancellation, stale grant quarantine)');
}

/* C03: an old validation cannot click in a different explicit arm; OBS never gates acceptance. */
{
 const old='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',next='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
 for(const scenario of ['old-validation','rearm-after-validation','obs-disabled-and-stalled']){
  const h=C();h.ctx.presenceState.armIdentity=old;h.ctx.config.observationEnabled=false;
  const expiresAt=Date.now()+500;
  h.ctx.emit=()=>new Promise(()=>{}); // the OBS sink is deliberately unavailable
  h.ctx.chrome.runtime.sendMessage=async m=>{
   if(m.type==='SIGNAL_PRESENCE_AUTHORIZE')return {ok:true,generation:2,armIdentity:old,expiresAt};
   if(m.type==='SIGNAL_PRESENCE_VALIDATE'){
    if(scenario==='rearm-after-validation')h.ctx.presenceState.armIdentity=next;
    return {ok:true,generation:2,armIdentity:scenario==='old-validation'?next:old,expiresAt};
   }
   if(m.type==='SIGNAL_PRESENCE_RELEASE')return {ok:true,released:true};
   throw Error('unexpected RPC');
  };
  await h.ctx.run();assert.equal(h.clicks(),scenario==='obs-disabled-and-stalled'?1:0,scenario);
 }
 console.log('AC_POST063_C03=PASS (final arm identity, stale validation, OBS disabled/stalled)');
}

/* AC R11 C04: only a fresh, fully checked authorization after exact release. */
{
 const loadHarness=async(f,marker)=>{const s=fs.readFileSync(f,'utf8'),i=s.indexOf(marker);assert.ok(i>=0);return (await import('data:text/javascript;base64,'+Buffer.from(s.slice(0,i)+'\nexport {harness};').toString('base64'))).harness;};
 const W=await loadHarness('tools/presence-guard-test.mjs','const h=harness();'),D=await loadHarness('tools/presence-connect-test.mjs','let h=harness();');
 const tick=()=>new Promise(r=>setImmediate(r));let count=0;
 const create=async()=>{const g=W({}, {}, undefined,true);g.setNow(null);await g.guard.arm(60);await g.intervals[1]();return g;};
 const removed=(g,id=88)=>g.chrome.tabs.onRemoved.emit(id,{windowId:12,isWindowClosing:false});
 const req=g=>({type:'SIGNAL_PRESENCE_AUTHORIZE',modality:'OPI',requestId:crypto.randomUUID(),attemptId:crypto.randomUUID(),generation:g.guard.snapshot().generation,armIdentity:g.guard.snapshot().armIdentity});
 for(const mode of ['eligible','own-tab','created','second-invalidation','wrong-document','wrong-attempt','wrong-request','validated','expired','rearmed','stale-generation','stale-arm','nonexact-sender','subframe','locked']){
  const g=await create(),m=req(g),grant=await g.message(m,g.sender);assert.ok(grant.ok,mode);
  const v={...m,type:'SIGNAL_PRESENCE_VALIDATE'};let sender=g.sender;
  if(mode==='validated')assert.equal((await g.message(v,sender)).ok,true);
  if(mode==='own-tab')removed(g,g.sender.tab.id);else if(mode==='created')g.chrome.tabs.onCreated.emit({id:88});else removed(g);
  if(mode==='second-invalidation')g.chrome.tabs.onReplaced.emit(77,76);
  if(mode==='wrong-document')sender={...sender,documentId:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'};
  if(mode==='wrong-attempt')v.attemptId=crypto.randomUUID();
  if(mode==='wrong-request')v.requestId=crypto.randomUUID();
  if(mode==='expired')g.setNow(grant.expiresAt+1);
  if(mode==='rearmed')await g.guard.arm(60);
  if(mode==='stale-generation')v.generation--;
  if(mode==='stale-arm')v.armIdentity=crypto.randomUUID();
  if(mode==='nonexact-sender')sender={...sender,url:sender.url+'/statistics'};
  if(mode==='subframe')sender={...sender,frameId:1};
  if(mode==='locked')g.stateChanged.emit('locked');
  const rr=await g.message(v,sender);assert.equal(rr.ok,false,mode);assert.equal(rr.retryBeforeClick==='TAB_REMOVED',mode==='eligible',mode+' hint');
  if(mode==='eligible'){assert.equal(rr.retryRequestId,m.requestId);assert.equal(rr.authorizationDiagnostic.retryBeforeClick,'TAB_REMOVED');assert.equal((await g.message(req(g),sender)).error,'authorization-lease-active','old lease never reused');}
  count++;
 }
 const cases=[['eligible',1,2],['already-validated',0,1],['release-denied',0,1],['release-timeout',0,1],['release-late',0,1],['dialog-removed',0,1],['button-detached',0,1],['button-disabled',0,1],['button-invisible',0,1],['VRI',0,1],['active-call',0,1],['rearm',0,1],['lock',0,1],['second-removal',0,2],['duplicate-trigger',1,2],['fresh-call-in-other-tab',0,2],['wrong-doc-second',0,2],['expired-grant',0,1],['normal',1,1]];
 const results=[];
 for(const [mode,wantClick,wantAuth] of cases){
  const g=await create(),h=D();h.ctx.presenceState=g.guard.snapshot();h.ctx.chrome.runtime.id='id';let auths=0,vals=0,releases=0,requestIds=[],releaseUnblock,started=performance.now(),mono=0;
  h.ctx.performance={now:()=>mono};
  g.chrome.tabs.sendMessage=async(_,m)=>{h.ctx.revokedAuthorizationRequestId=m.requestId;};
  h.ctx.chrome.runtime.sendMessage=async m=>{
   if(m.type==='SIGNAL_PRESENCE_AUTHORIZE'){
    auths++;requestIds.push(m.requestId);
    const sender=mode==='wrong-doc-second'&&auths===2?{...g.sender,frameId:1}:g.sender;
    const grant=await g.message(m,sender);
    if(grant.ok&&mode!=='normal'&&mode!=='already-validated'&&(auths===1||mode==='second-removal'))removed(g);
    return grant;
   }
   if(m.type==='SIGNAL_PRESENCE_VALIDATE'){
    vals++;const rr=await g.message(m,g.sender);
    if(mode==='already-validated'){assert.ok(rr.ok);removed(g);}
    if(mode==='expired-grant')h.ctx.Date=class extends Date{static now(){return Date.now()+100000;}};
    return rr;
   }
   if(m.type==='SIGNAL_PRESENCE_RELEASE'){
    releases++;
    if(releases!==1||mode==='normal')return g.message(m,g.sender);
    if(mode==='release-denied')return {ok:false,released:false};
    if(mode==='release-timeout')return new Promise(r=>releaseUnblock=r);
    if(mode==='release-late')mono+=121;
    if(mode==='dialog-removed')h.dialogVisible(false);
    if(mode==='button-detached')h.button.isConnected=false;
    if(mode==='button-disabled')h.button.disabled=true;
    if(mode==='button-invisible')h.visible(false);
    if(mode==='VRI')h.dialog.innerText='Caller is requesting interpretation Video interpreting';
    if(mode==='active-call')h.route(true);
    if(mode==='rearm'){await g.guard.arm(60);h.ctx.presenceState=g.guard.snapshot();}
    if(mode==='lock'){g.stateChanged.emit('locked');h.ctx.presenceState=g.guard.snapshot();h.ctx.labSafetyLock=true;}
    if(mode==='duplicate-trigger')await h.ctx.run();
    if(mode==='fresh-call-in-other-tab')g.chrome.tabs.query=async opts=>opts.url?[{id:99,url:'https://app.cloudinterpreter.com/call/fixture'}]:[{id:7,url:g.sender.url}];
    return g.message(m,g.sender);
   }
   throw Error('unexpected RPC '+m.type);
  };
  const run=h.ctx.run();
  if(mode==='release-timeout'){
   for(let i=0;i<20&&!releaseUnblock;i++)await tick();
   assert.equal(typeof releaseUnblock,'function');const t=h.timers().find(x=>!x.cleared&&x.ms===120);assert.ok(t);t.fn();await run;releaseUnblock({ok:true,released:true,generation:g.guard.snapshot().generation});
  }else await run;
  await tick();assert.equal(h.clicks(),wantClick,mode+' clicks');assert.equal(auths,wantAuth,mode+' auths');assert.equal(new Set(requestIds).size,requestIds.length,mode+' fresh IDs');
  assert.equal(h.events().filter(x=>x.action==='CONNECT_CLICKED').length,wantClick,mode+' event/click');
  if(mode==='eligible'||mode==='duplicate-trigger')assert.equal(h.events().filter(x=>x.action==='AUTO_ANSWER_RETRY_SCHEDULED'&&x.payload.reasonCode==='tab-removal-before-validation').length,1);
  results.push({mode,clicks:h.clicks(),auths,vals,releases,fixtureMs:Number((performance.now()-started).toFixed(2))});count++;
 }
 console.log('AC_R11_C04='+JSON.stringify({status:'PASS',count,results,synthetic:true}));
}

/* AC R11 C09: incident 09:31, typed proof and bounded fresh recovery. */
{
 const rows=[],tick=()=>new Promise(r=>setImmediate(r));
 const stale=g=>({...g.sender,url:g.sender.url+'/statistics'});
 async function guardCase(mode){
  const g=H({}, {}, undefined,true);const wall=Date.now();g.setNow(wall);await g.guard.arm(60);await g.intervals[1]();
  const req={type:'SIGNAL_PRESENCE_AUTHORIZE',modality:'OPI',attemptId:crypto.randomUUID(),requestId:crypto.randomUUID(),generation:g.guard.snapshot().generation,armIdentity:g.guard.snapshot().armIdentity};
  g.chrome.scripting={executeScript:async()=>[{documentId:g.sender.documentId,frameId:0,result:true}]};
  const grant=await g.message(req,stale(g));assert.equal(grant.ok,true,mode+' grant');
  const modes={'no-script':'SCRIPTING_UNAVAILABLE','script-error':'SCRIPT_ERROR','wrong-frame':'DOCUMENT_FRAME_MISMATCH','wrong-doc':'DOCUMENT_ID_MISMATCH','wrong-route':'DOCUMENT_ROUTE_MISMATCH','empty-result':'DOCUMENT_RESULT_COUNT','tab-mismatch':'TAB_UNVERIFIED','deadline':'DEADLINE_EXCEEDED','api-error':'API_ERROR','clock-regressed':'CLOCK_REGRESSED'};
  if(mode==='no-script')delete g.chrome.scripting;
  if(mode==='script-error')g.chrome.scripting.executeScript=async()=>{throw Error('fixture')};
  if(mode==='wrong-frame')g.chrome.scripting.executeScript=async()=>[{documentId:g.sender.documentId,frameId:1,result:true}];
  if(mode==='wrong-doc')g.chrome.scripting.executeScript=async()=>[{documentId:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',frameId:0,result:true}];
  if(mode==='wrong-route')g.chrome.scripting.executeScript=async()=>[{documentId:g.sender.documentId,frameId:0,result:false}];
  if(mode==='empty-result')g.chrome.scripting.executeScript=async()=>[];
  if(mode==='tab-mismatch')g.chrome.tabs.get=async id=>({id,url:g.sender.url+'/statistics'});
  if(mode==='api-error')g.chrome.tabs.get=async()=>{throw Error('fixture')};
  if(mode==='deadline')g.chrome.scripting.executeScript=async()=>{g.setNow(wall+121);return [{documentId:g.sender.documentId,frameId:0,result:true}]};
  if(mode==='clock-regressed')g.chrome.scripting.executeScript=async()=>{g.setNow(wall-1);return [{documentId:g.sender.documentId,frameId:0,result:true}]};
  const v=await g.message({...req,type:'SIGNAL_PRESENCE_VALIDATE'},stale(g));
  assert.equal(v.ok,mode==='verified',mode);
  if(mode!=='verified'){assert.equal(v.error,'authorization-document-revalidation-failed',mode);assert.equal(v.proofTiming.outcome,modes[mode],mode);assert.equal(v.authorizationDiagnostic.proofTiming.outcome,modes[mode],mode);assert.equal(v.proofTiming.budgetMs,120);}
  return {mode,ok:v.ok,outcome:v.proofTiming?.outcome||'VERIFIED'};
 }
 for(const mode of ['verified','no-script','script-error','wrong-frame','wrong-doc','wrong-route','empty-result','tab-mismatch','deadline','api-error','clock-regressed'])rows.push(await guardCase(mode));
 async function clientCase(mode){
  const wall=Date.now();let mono=0;
  const g=H({}, {}, undefined,true);g.setNow(wall);await g.guard.arm(60);await g.intervals[1]();
  const h=C();h.ctx.presenceState=g.guard.snapshot();h.ctx.chrome.runtime.id='id';h.ctx.performance={now:()=>mono};h.ctx.Date=class extends Date{static now(){return wall+mono;}};
  const advance=x=>{mono+=x;g.setNow(wall+mono)};
  let auths=0,validates=0,releases=0,firstResponse,releaseArgs=[],requestIds=[];
  g.chrome.scripting={executeScript:async()=>[{documentId:g.sender.documentId,frameId:0,result:true}]};
  h.ctx.chrome.runtime.sendMessage=async m=>{
   if(m.type==='SIGNAL_PRESENCE_AUTHORIZE'){auths++;requestIds.push(m.requestId);const x=await g.message(m,stale(g));advance(auths===1?141:20);return x;}
   if(m.type==='SIGNAL_PRESENCE_VALIDATE'){
    validates++;
    if(validates===1){
     if(mode==='late-valid'){const x=await g.message(m,stale(g));assert.ok(x.ok);advance(551);return x;}
     if(mode==='permanent'){g.chrome.scripting.executeScript=async()=>[{documentId:g.sender.documentId,frameId:0,result:false}];return g.message(m,stale(g));}
     if(mode==='withdrawn'){h.dialogVisible(false);h.button.isConnected=false;}
     if(mode==='timeout-no-reply'){return new Promise(r=>firstResponse=r);}
     if(mode==='deadline'||mode==='repeat'||mode==='withdrawn'||mode==='release-denied'||mode==='rearm'||mode==='late-release'||mode==='duplicate'){
      g.chrome.scripting.executeScript=async()=>{advance(121);return [{documentId:g.sender.documentId,frameId:0,result:true}]};
      const x=await g.message(m,stale(g));assert.equal(x.proofTiming.outcome,'DEADLINE_EXCEEDED');return x;
     }
     if(mode==='scheduler-delayed'){advance(551);h.dialogVisible(false);h.button.isConnected=false;return {ok:false,error:'authorization-document-revalidation-failed'};}
    }
    if(mode==='repeat'){g.chrome.scripting.executeScript=async()=>{advance(121);return [{documentId:g.sender.documentId,frameId:0,result:true}]};return g.message(m,stale(g));}
    g.chrome.scripting.executeScript=async()=>[{documentId:g.sender.documentId,frameId:0,result:true}];advance(20);return g.message(m,stale(g));
   }
   if(m.type==='SIGNAL_PRESENCE_RELEASE'){
    releases++;releaseArgs.push(m);
    if(mode==='release-denied')return {ok:false,released:false};
    if(mode==='late-release')advance(121);
    if(mode==='rearm'){await g.guard.arm(60);h.ctx.presenceState=g.guard.snapshot();}
    if(mode==='duplicate')await h.ctx.run();
    g.chrome.scripting.executeScript=async()=>[{documentId:g.sender.documentId,frameId:0,result:true}];
    return g.message(m,stale(g));
   }
   throw Error('unexpected RPC '+m.type);
  };
  const run=h.ctx.run();
  if(mode==='timeout-no-reply'){
   for(let i=0;i<40&&!firstResponse;i++)await tick();
   assert.equal(typeof firstResponse,'function');advance(400);
   const timer=h.timers().find(x=>!x.cleared&&x.ms===400);assert.ok(timer);timer.fn();await run;
   firstResponse({ok:true,generation:g.guard.snapshot().generation,armIdentity:g.guard.snapshot().armIdentity,expiresAt:wall+600});await tick();
   assert.equal(h.ctx.runtimeMarker.acLateRpcTrace?.length,1);
  }else await run;
  await tick();
  const clicks=['deadline','duplicate','timeout-no-reply'].includes(mode)?1:0;
  const wantAuth=['deadline','duplicate','timeout-no-reply','repeat'].includes(mode)?2:1;
  assert.equal(h.clicks(),clicks,mode+' clicks');assert.equal(auths,wantAuth,mode+' auths');assert.equal(new Set(requestIds).size,requestIds.length,mode+' request IDs');
  assert.equal(h.events().filter(x=>x.action==='CONNECT_CLICKED').length,clicks);
  if(mode==='deadline'||mode==='timeout-no-reply'||mode==='duplicate')assert.equal(releaseArgs[0].cancelBeforeClick,true,mode+' cancellation');
  return {mode,clicks,auths,validates,releases,mono,late:h.ctx.runtimeMarker.acLateRpcTrace?.length||0};
 }
 for(const mode of ['deadline','timeout-no-reply','late-valid','permanent','withdrawn','release-denied','rearm','late-release','duplicate','repeat','scheduler-delayed'])rows.push(await clientCase(mode));
 console.log('AC_R11_C09='+JSON.stringify({status:'PASS',count:rows.length,rows,synthetic:true}));
}


/* C09-R02 independent worker journal and split clocks. */
{
 const text=fs.readFileSync('tools/presence-guard-test.mjs','utf8'),header=text.slice(0,text.indexOf('const h=harness();'));
 const anchor='const ctx={chrome,crypto,Date:';
 assert.equal(header.split(anchor).length,2);
 const W=(await load(header.replace(anchor,'const ctx={chrome,crypto,performance:globalThis.performance,Date:')+'\nexport {harness};')).harness;
 const rows=[];
 for(const mode of ['success','failed-proof','cold','quarantine']){
  const g=W({}, {}, undefined,true);g.setNow(null);await g.guard.arm(60);
  if(mode!=='cold')await g.intervals[1]();
  const m={type:'SIGNAL_PRESENCE_AUTHORIZE',modality:'OPI',requestId:crypto.randomUUID(),attemptId:crypto.randomUUID(),generation:g.guard.snapshot().generation,armIdentity:g.guard.snapshot().armIdentity};
  const s=mode==='cold'?{...g.sender,url:g.sender.url+'/statistics'}:g.sender;
  g.chrome.scripting={executeScript:async()=>[{documentId:g.sender.documentId,frameId:0,result:true}]};
  const grant=await g.message(m,s);assert.equal(grant.ok,true,mode);assert.ok(grant.obsRpc.handlerMs>=grant.obsRpc.startupMs);assert.ok(grant.obsRpc.responseReadyMs>=grant.obsRpc.handlerMs);
  if(mode==='cold'){assert.equal(grant.obsRpc.verificationSource,'COLD');assert.equal(grant.obsRpc.coldChecks.documentStatus,'VERIFIED');for(const k of ['storage','idle','activeCalls','tab','document'])assert.ok(grant.obsRpc.coldChecks[k+'EndMs']>=grant.obsRpc.coldChecks[k+'StartMs'],k);}
  let sender=g.sender;
  if(mode==='failed-proof'){sender={...g.sender,url:g.sender.url+'/statistics'};g.chrome.scripting.executeScript=async()=>[{documentId:g.sender.documentId,frameId:0,result:false}];}
  if(mode==='quarantine'){
   sender={...g.sender,url:g.sender.url+'/statistics'};let unblock;g.chrome.scripting.executeScript=()=>new Promise(r=>unblock=r);
   const first=await g.message({...m,type:'SIGNAL_PRESENCE_VALIDATE'},sender);assert.equal(first.proofTiming.outcome,'DEADLINE_EXCEEDED');
   const q=await g.message({...m,type:'SIGNAL_PRESENCE_VALIDATE'},sender);assert.equal(q.proofTiming.outcome,'DEPENDENCY_QUARANTINED');assert.ok(q.proofTiming.pendingAtStart>0);unblock([{documentId:g.sender.documentId,frameId:0,result:true}]);await tick();g.chrome.scripting.executeScript=async()=>[{documentId:g.sender.documentId,frameId:0,result:true}];
  }
  const res=await g.message({...m,type:'SIGNAL_PRESENCE_VALIDATE'},sender);
  assert.equal(res.ok,mode!=='failed-proof',mode);assert.ok(res.obsRpc.responseReadyMs>=res.obsRpc.handlerMs);
  if(mode==='failed-proof')assert.equal(res.obsRpc.pinnedProof.outcome,'DOCUMENT_ROUTE_MISMATCH');
  for(let i=0;i<10;i++)await tick();
  const journal=g.data.signalAutoAnswerDiagnosticsV1.entries.filter(x=>x.requestId===m.requestId);
  assert.ok(journal.some(x=>x.stage==='SIGNAL_PRESENCE_AUTHORIZE'&&x.kind==='RPC_TERMINAL'&&x.reason==='OK'&&x.obsRpc.workerOriginMs===grant.obsRpc.workerOriginMs));
  assert.ok(journal.some(x=>x.stage==='SIGNAL_PRESENCE_VALIDATE'&&x.obsRpc&&x.obsRpc.responseReadyMs>=x.obsRpc.handlerMs));
  rows.push({mode,terminalRows:journal.length,success:res.ok});
 }
 console.log('AC_R11_C09_TRACE='+JSON.stringify({status:'PASS',count:rows.length,rows,synthetic:true}));
}

/* SI66 end-to-end synthetic replay: same guard, genuine client functions,
   positive call-route proof, then seven new offers. No browser or portal. */
{
 const g=H();g.setNow(null);await g.guard.arm(60);
 const initial=g.guard.snapshot(),call='https://app.cloudinterpreter.com/call/synthetic-si66';
 const extract=fs.readFileSync('extension/content.js','utf8');
 const a=extract.indexOf('  function detectAvailability() {'),b=extract.indexOf('  function mediaSnapshot(reason) {',a);
 assert.ok(a>=0&&b>a);
 const sent=[];
 function client(){
   const h=C();h.ctx.presenceState=g.guard.snapshot();h.ctx.lastAvailability='online';
   h.ctx.readAvailabilityState=()=>h.ctx.availability;
   h.ctx.emitAutoAnswerReadiness=()=>{};h.ctx.isAuthorizedProfilePage=()=>true;
   h.ctx.chrome.runtime.sendMessage=async m=>{const sender=m.routeConfirmed?{...g.sender,tab:{id:7,url:call}}:g.sender;
     const r=await g.message(m,sender);sent.push({type:m.type,result:r});return r;};
   vm.runInContext(extract.slice(a,b)+'\nthis.detect=detectAvailability;',h.ctx);
   return h;
 }
 const first=client();await first.ctx.run();assert.equal(first.clicks(),1);
 first.ctx.availability='offline';first.ctx.detect();await tick();await tick();
 assert.equal(sent.find(x=>x.type==='SIGNAL_PRESENCE_END').result.reason,'call-handoff-pending');
 assert.equal(g.guard.snapshot().armed,false);
 g.chrome.tabs.get=async id=>({id,url:call});
 g.chrome.scripting={executeScript:async opts=>[{frameId:0,documentId:g.sender.documentId,result:true}]};
 const release=await first.ctx.releasePresenceAuthorization(first.ctx.answerFlow.authorizationRequestId,'call-route-confirmed',first.ctx.answerFlow.attemptId);
 assert.equal(release.reason,'call-handoff-confirmed');
 assert.equal(g.guard.snapshot().generation,initial.generation);
 assert.equal(g.guard.snapshot().armIdentity,initial.armIdentity);
 g.chrome.tabs.get=async id=>({id,url:g.sender.url});
 for(let n=0;n<7;n++){
   const h=client();await h.ctx.run();await h.ctx.run();
   assert.equal(h.clicks(),1,'one click per subsequent eligible offer '+n);
   await h.ctx.releasePresenceAuthorization(h.ctx.answerFlow.authorizationRequestId,'fixture-terminal',h.ctx.answerFlow.attemptId);
 }
 assert.equal(sent.filter(x=>x.type==='SIGNAL_PRESENCE_AUTHORIZE').length,8);
 assert.equal(sent.filter(x=>x.type==='SIGNAL_PRESENCE_VALIDATE'&&x.result.ok).length,8);
 console.log('AC_SI66_REPLAY PASS: 1 confirmed synthetic handoff + 7 subsequent eligible offers, 8 one-click attempts, no duplicate');
}
