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
  constructor(tag){this.tagName=tag.toUpperCase();this.isConnected=false;this.children=[];this.handlers={};this.style={setProperty:()=>{}};nodes.push(this)}
  setAttribute(){} attachShadow(){this.shadow=new FakeNode('shadow');return this.shadow}
  append(...items){for(const i of items){this.children.push(i);i.isConnected=true}}
  remove(){this.isConnected=false}
  addEventListener(k,cb){this.handlers[k]=cb}
  animate(frames,opts){animations.push({frames,opts})}
 }
 const doc={documentElement:new FakeNode('html'),fullscreenElement:null,createElement:t=>new FakeNode(t)};
 const dom=vm.createContext({Date:{now:()=>clock},document:doc,matchMedia:()=>({matches:false}),setTimeout:()=>0,chrome:{runtime:{sendMessage:async m=>messages.push(m)}}});
 assert.equal(vm.runInContext('('+overlayFn+')("notice-1",11000)',dom),true);
 assert.equal(animations.length,2);assert.match(animations[0].frames[0].transform,/translateX/);assert.equal(animations[0].opts.duration,300);
 assert.match(animations[1].frames[1].transform,/scale/);
 const button=nodes.find(x=>x.tagName==='BUTTON');
 button.handlers.click({isTrusted:false});assert.equal(messages.length,0);
 button.handlers.click({isTrusted:true,preventDefault(){},stopPropagation(){}});await wait();
 assert.equal(messages.length,1);assert.equal(messages[0].token,'notice-1');
 assert.equal(vm.runInContext('('+overlayFn+')("notice-1",11000)',dom),false,'dismissed notice is not redrawn');
 const reduced=vm.createContext({Date:{now:()=>clock},document:doc,matchMedia:()=>({matches:true}),setTimeout:()=>0,chrome:{runtime:{sendMessage:async()=>{}}}});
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
