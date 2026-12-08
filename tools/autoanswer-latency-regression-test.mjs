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
const validate={type:'SIGNAL_PRESENCE_VALIDATE',requestId:'lease-validation',generation:grant.generation};
assert.equal((await g.message(validate,{...g.sender,tab:{id:8,url:g.sender.tab.url}})).ok,false,'other tab cannot validate');
assert.equal((await g.message(validate,g.sender)).ok,true);
assert.equal((await g.message(validate,g.sender)).ok,false,'validation single use');
const g2=H();g2.setNow(Date.now());await g2.guard.arm(60);
const exp=await g2.guard.authorize({modality:'OPI',requestId:'expired'},g2.sender);
g2.setNow(exp.expiresAt+1);
assert.equal((await g2.message({type:'SIGNAL_PRESENCE_VALIDATE',requestId:'expired',generation:exp.generation},g2.sender)).ok,false,'expired grant rejected');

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
assert.equal((await p.message({type:'SIGNAL_PRESENCE_VALIDATE',requestId:'prepared-lease',generation:grantPrepared.generation},p.sender)).ok,false,'new active call revokes in-flight proof');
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
 const ctx={Array,String,Number,encodeURIComponent,config:{autoAnswerEnabled:true},presenceState:{armed:true,generation:2,reason:'explicit-availability'},labSafetyLock:false,
  isAuthorizedProfilePage:()=>true,normalized:s=>String(s).trim(),visibleElement:x=>{visibleReads++;return x.visible},PAGE_FAVICON_MARKER:'si-favicon',
  document:{querySelector:()=>link,querySelectorAll:()=>{scans++;return controls},createElement:()=>{let value='';return {setAttribute(){},getAttribute:k=>k==='href'?value:null,set href(v){writes++;value=v;},get href(){return value;},remove(){link=null;}}},head:{appendChild:x=>link=x}},
  chrome:{runtime:{sendMessage:m=>{if(m.type==='SIGNAL_PRESENCE_END')end++;return Promise.resolve({ok:true});}}},
  incomingAttemptId:null,lastAvailability:'',routeTemplate:()=>'/profile/<ID>',location:{origin:'https://example.invalid',pathname:'/profile/fixture'},RUNTIME_VERSION:'fixture',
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
