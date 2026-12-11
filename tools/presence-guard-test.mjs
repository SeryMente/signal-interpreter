import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const code=fs.readFileSync('extension/presence-guard.js','utf8');
const PROFILE='https://app.cloudinterpreter.com/profile/cmu2wuz1v0uwr07adbzb9djfz';
let checks=0;
function eq(a,b,label){assert.equal(a,b,label);checks++;}
function harness(seed={},sessionSeed={},popupPath='extension/ui/popup.html',prepared=false){
 let now=100000,idle='active',hold=null;
 const events=()=>({listeners:[],addListener(f){this.listeners.push(f)},emit(...args){this.listeners.forEach(f=>f(...args))}});
 const data={effectifConfig:{autoAnswerEnabled:true,presenceIdleSeconds:60},...seed};
 const sessionData={...sessionSeed};
 const changed=events(),stateChanged=events(),messages=events(),intervals=[],alarms=events(),scheduledAlarms=new Map();
 const chrome={runtime:{id:'id',getURL:p=>'chrome-extension://id/'+p,getManifest:()=>({action:{default_popup:popupPath}}),onMessage:messages,lastError:null},idle:{onStateChanged:stateChanged,queryState:(s,cb)=>{if(hold)hold(cb);else cb(idle)},setDetectionInterval:s=>{}},alarms:{onAlarm:alarms,create:(name,info)=>scheduledAlarms.set(name,info),clear:async name=>scheduledAlarms.delete(name)},storage:{onChanged:changed,local:{get:async keys=>Object.fromEntries(keys.map(k=>[k,data[k]])),set:async patch=>{let c={};for(let k in patch){c[k]={oldValue:data[k],newValue:patch[k]};data[k]=patch[k]}changed.emit(c,'local')}},session:{get:async keys=>Object.fromEntries(keys.map(k=>[k,sessionData[k]])),set:async patch=>Object.assign(sessionData,patch),remove:async key=>{delete sessionData[key]}}},tabs:{get:async id=>({id,url:PROFILE}),query:async()=>[]}};
 if(prepared){
   for(const n of ['onCreated','onUpdated','onRemoved','onReplaced'])chrome.tabs[n]=events();
   chrome.tabs.query=async opts=>Object.keys(opts).length===0?[{id:7,url:PROFILE}]:[];
   chrome.tabs.get=async id=>({id,url:PROFILE});
 }
 const ctx={chrome,crypto,Date:class extends Date{static now(){return now===null?Date.now():now}},setInterval:f=>intervals.push(f),setTimeout,clearTimeout,self:{}};
 ctx.self=ctx;ctx.URL=URL;vm.createContext(ctx);vm.runInContext(code,ctx);
 const sender={id:'id',frameId:0,documentId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',documentLifecycle:'active',url:PROFILE,tab:{id:7,url:PROFILE}};
 const rawGuard=ctx.SignalPresenceGuard,guard=Object.create(rawGuard);
 // Historical direct-call fixtures model current-generation messages; new negative cases use rawGuard.
 guard.authorize=async (m,s)=>{if(!Object.hasOwn(m,'generation')){if(!rawGuard.snapshot().armed)await new Promise(r=>messages.listeners[0]({type:'SIGNAL_PRESENCE_STATUS'},{id:'id',url:'chrome-extension://id/'+popupPath},r));m={...m,generation:rawGuard.snapshot().generation,armIdentity:rawGuard.snapshot().armIdentity};}return rawGuard.authorize(m,s);};
 return {guard,rawGuard,chrome,data,sessionData,sender,popupSender:{id:'id',url:'chrome-extension://id/'+popupPath},stateChanged,intervals,alarms,scheduledAlarms,setIdle:v=>idle=v,setNow:v=>now=v,hold:f=>hold=f,message:(m,s)=>new Promise(resolve=>messages.listeners[0](m,s,resolve))};
}
const h=harness();
eq(h.guard.snapshot().armed,false,'upgraded stored enabled does not arm');
eq((await h.guard.authorize({modality:'OPI',requestId:'a'},h.sender)).ok,false,'unarmed blocks');
eq((await h.guard.arm(150)).ok,false,'revoked 150s never implicit policy');
eq((await h.message({type:'SIGNAL_PRESENCE_ARM',idleSeconds:60},h.sender)).ok,false,'web content cannot arm');
const popupRepo=harness();
eq((await popupRepo.message({type:'SIGNAL_PRESENCE_STATUS'},popupRepo.popupSender)).ok,true,'repo-layout popup path is authorized from the manifest');
eq((await popupRepo.message({type:'SIGNAL_PRESENCE_ARM',idleSeconds:60},popupRepo.popupSender)).ok,true,'repo-layout popup explicitly arms availability');
const popupPackaged=harness({}, {}, 'ui/popup.html');
eq((await popupPackaged.message({type:'SIGNAL_PRESENCE_STATUS'},popupPackaged.popupSender)).ok,true,'packaged extension popup path is authorized from the manifest');
eq((await popupPackaged.message({type:'SIGNAL_PRESENCE_ARM',idleSeconds:60},popupPackaged.popupSender)).ok,true,'packaged extension popup explicitly arms availability');
eq((await popupPackaged.message({type:'SIGNAL_PRESENCE_ARM',idleSeconds:60},{...popupPackaged.popupSender,url:'chrome-extension://id/other.html'})).error,'popup-only','non-manifest extension page cannot arm');
eq((await h.guard.arm(60)).ok,true,'explicit valid selection arms');
eq((await h.guard.authorize({modality:'VRI',requestId:'v'},h.sender)).ok,false,'video manual only');
eq((await h.guard.authorize({modality:'UNKNOWN',requestId:'u'},h.sender)).ok,false,'unknown modality blocks');
eq((await h.guard.authorize({modality:'OPI',requestId:'f'},{...h.sender,frameId:1})).ok,false,'subframe blocks');
eq((await h.guard.authorize({modality:'OPI',requestId:'o'},{...h.sender,url:'https://example.org'})).ok,false,'wrong origin blocks');
eq((await h.guard.authorize({modality:'OPI',requestId:'a'},h.sender)).ok,true,'verified phone gets short-lived grant');
eq((await h.guard.authorize({modality:'OPI',requestId:'a'},h.sender)).ok,false,'same grant request cannot replay');
eq((await h.guard.authorize({modality:'OPI',requestId:'other'}, {...h.sender,tab:{id:8,url:PROFILE}})).ok,false,'cross-tab reservation blocks double click');

const lease=harness();await lease.guard.arm(60);
const leaseGrant=await lease.guard.authorize({modality:'OPI',requestId:'lease-1'},lease.sender);
eq(leaseGrant.ok,true,'eligible OPI receives a single-use authorization lease');
eq((await lease.guard.authorize({modality:'OPI',requestId:'lease-2'},lease.sender)).error,'authorization-lease-active','active lease blocks overlapping answer attempts');
eq((await lease.message({type:'SIGNAL_PRESENCE_RELEASE',requestId:'wrong'},lease.sender)).error,'lease-mismatch','wrong release token cannot free another attempt');
eq((await lease.message({type:'SIGNAL_PRESENCE_RELEASE',requestId:'lease-1'},{...lease.sender,tab:{id:8,url:PROFILE}})).error,'lease-mismatch','another tab cannot release the lease');
const released=await lease.message({type:'SIGNAL_PRESENCE_RELEASE',requestId:'lease-1'},lease.sender);
eq(released.ok,true,'lease owner can release by exact request identity');
eq(released.released,true,'matching lease is released');
eq(lease.guard.snapshot().armed,true,'releasing a failed attempt does not disarm operator presence');
eq((await lease.guard.authorize({modality:'OPI',requestId:'lease-2'},lease.sender)).ok,true,'next eligible call can obtain a lease immediately after release');
const callUrl='https://app.cloudinterpreter.com/call/call-fixture';
const callSender={...lease.sender,url:callUrl,tab:{id:7,url:callUrl}};
eq((await lease.message({type:'SIGNAL_PRESENCE_RELEASE',requestId:'lease-2'},callSender)).released,true,'confirmed call route can release its own authorization lease');

eq((await lease.message({type:'SIGNAL_PRESENCE_RELEASE',requestId:'lease-2'},{...callSender,url:'https://example.org/call/call-fixture'})).error,'sender-not-authorized','foreign origin cannot release a lease');
eq((await lease.message({type:'SIGNAL_PRESENCE_RELEASE',requestId:'lease-2'},{...callSender,url:'https://app.cloudinterpreter.com/dashboard'})).error,'sender-not-authorized','unapproved platform route cannot release a lease');

eq((await lease.guard.authorize({modality:'OPI',requestId:'lease-1'},lease.sender)).error,'stale-or-used','released request id remains non-replayable');
const expired=harness();await expired.guard.arm(60);
await expired.guard.authorize({modality:'OPI',requestId:'lease-expired'},expired.sender);
expired.setNow(116000);
eq((await expired.guard.authorize({modality:'OPI',requestId:'after-expiry'},expired.sender)).ok,true,'lease self-expires if content runtime disappears');

h.setIdle('idle');h.stateChanged.emit('idle');eq(h.guard.snapshot().armed,false,'OS idle revokes');
h.setIdle('active');h.stateChanged.emit('active');eq(h.guard.snapshot().armed,false,'return never rearms');
await h.guard.arm(60);h.stateChanged.emit('locked');h.stateChanged.emit('active');eq(h.guard.snapshot().armed,false,'unlock never rearms');
await h.guard.arm(60);h.setNow(180001);eq((await h.guard.authorize({modality:'OPI',requestId:'s'},h.sender)).ok,true,'MV3 worker suspension alone does not revoke explicit presence when OS idle state remains active');
await h.guard.arm(60);await h.chrome.storage.local.set({signalLabLock:true});eq(h.guard.snapshot().armed,false,'lab immediately revokes');
eq((await h.guard.arm(60)).ok,false,'cannot arm in lab');
await h.chrome.storage.local.set({signalLabLock:false});await h.guard.arm(60);await h.chrome.storage.local.set({effectifConfig:{autoAnswerEnabled:false,presenceIdleSeconds:60}});eq(h.guard.snapshot().armed,false,'config off revokes');
h.data.effectifConfig={autoAnswerEnabled:true,presenceIdleSeconds:60};await h.guard.arm(60);
let release;h.hold(cb=>release=cb);const pending=h.guard.authorize({modality:'OPI',requestId:'race'},h.sender);
await new Promise(r=>setImmediate(r));h.guard.disarm('locked');release('active');eq((await pending).ok,false,'lock racing query invalidates grant');
h.hold(null);await h.guard.arm(60);h.chrome.tabs.get=async()=>({url:PROFILE+'/call/private'});eq((await h.guard.authorize({modality:'OPI',requestId:'route'},h.sender)).ok,false,'live route revalidated');
h.chrome.tabs.get=async()=>{throw Error('closed')};eq((await h.guard.authorize({modality:'OPI',requestId:'closed'},h.sender)).ok,false,'closed tab fails closed');
eq(h.guard.snapshot().armed,true,'transient tab verification error rejects this attempt without erasing explicit availability');
const missing=harness();delete missing.chrome.idle;eq((await missing.guard.arm(60)).ok,false,'missing permission/API blocks');
const err=harness();err.chrome.runtime.lastError={message:'not allowed'};eq((await err.guard.arm(60)).ok,false,'API error blocks');
const restart=harness({signalPresenceGuard:{armed:true,generation:8}});eq(restart.guard.snapshot().armed,false,'local preference snapshot never arms after extension reload');
const slash=harness();eq((await slash.guard.arm(60)).ok,true,'operator explicitly arms before URL normalization test');
const slashSender={...slash.sender,url:PROFILE+'/?source=runtime#profile',tab:{id:7,url:PROFILE+'/' }};
eq((await slash.guard.authorize({modality:'OPI',requestId:'slash'},slashSender)).ok,true,'authorized profile accepts one trailing slash and query/hash without broadening route');
const badPath={...slash.sender,url:PROFILE+'/extra',tab:{id:7,url:PROFILE+'/extra'}};
eq((await slash.guard.authorize({modality:'OPI',requestId:'bad-path'},badPath)).error,'sender-not-authorized','profile subpath remains blocked');
const badUser={...slash.sender,url:'https://user@app.cloudinterpreter.com/profile/cmu2wuz1v0uwr07adbzb9djfz',tab:{id:7,url:'https://user@app.cloudinterpreter.com/profile/cmu2wuz1v0uwr07adbzb9djfz'}};
eq((await slash.guard.authorize({modality:'OPI',requestId:'bad-user'},badUser)).error,'sender-not-authorized','userinfo cannot spoof the trusted profile');
const persisted=harness();eq((await persisted.guard.arm(60)).ok,true,'explicit confirmation arms and persists within current browser session');
eq(persisted.sessionData.signalPresenceGuardSession.armed,true,'session storage contains explicit arm marker');
const resumed=harness({},persisted.sessionData);
eq((await resumed.guard.authorize({modality:'OPI',requestId:'after-worker-restart'},resumed.sender)).ok,true,'same browser session restores presence after MV3 worker restart');
eq(resumed.guard.snapshot().armed,true,'restored state remains armed after live idle/config/lock revalidation');
const reload=harness({},{});eq((await reload.guard.authorize({modality:'OPI',requestId:'after-extension-reload'},reload.sender)).error,'presence-disarmed','extension reload starts disarmed because session storage is cleared');
const lockedResume=harness({signalLabLock:true},persisted.sessionData);eq((await lockedResume.guard.authorize({modality:'OPI',requestId:'locked-resume'},lockedResume.sender)).error,'presence-disarmed','laboratory lock prevents restoring session authorization');await new Promise(r=>setImmediate(r));eq(lockedResume.sessionData.signalPresenceGuardSession,undefined,'laboratory lock clears the resumable authorization');
const disabledResume=harness({effectifConfig:{autoAnswerEnabled:false,presenceIdleSeconds:60}},persisted.sessionData);eq((await disabledResume.guard.authorize({modality:'OPI',requestId:'disabled-resume'},disabledResume.sender)).error,'presence-disarmed','disabled Auto-Answer prevents restoring session authorization');await new Promise(r=>setImmediate(r));eq(disabledResume.sessionData.signalPresenceGuardSession,undefined,'disabled Auto-Answer clears the resumable authorization');
const idleResume=harness({},persisted.sessionData);idleResume.setIdle('idle');eq((await idleResume.guard.authorize({modality:'OPI',requestId:'idle-resume'},idleResume.sender)).error,'presence-disarmed','OS idle state prevents restoring session authorization');await new Promise(r=>setImmediate(r));eq(idleResume.sessionData.signalPresenceGuardSession,undefined,'OS idle clears the resumable authorization');
const lockedIdleResume=harness({},persisted.sessionData);lockedIdleResume.setIdle('locked');eq((await lockedIdleResume.guard.authorize({modality:'OPI',requestId:'locked-idle-resume'},lockedIdleResume.sender)).error,'presence-disarmed','confirmed OS lock blocks session restoration');await new Promise(r=>setImmediate(r));eq(lockedIdleResume.sessionData.signalPresenceGuardSession,undefined,'confirmed OS lock clears the resumable authorization');
const revoke=harness();await revoke.guard.arm(60);revoke.guard.disarm('manual-pause');await new Promise(r=>setImmediate(r));
eq(revoke.guard.snapshot().armed,false,'manual pause disarms immediately');
eq(revoke.sessionData.signalPresenceGuardSession,undefined,'manual pause removes the resumable session authorization');
const idleRevoke=harness();await idleRevoke.guard.arm(60);idleRevoke.setIdle('idle');idleRevoke.stateChanged.emit('idle');await new Promise(r=>setImmediate(r));
eq(idleRevoke.sessionData.signalPresenceGuardSession,undefined,'OS idle revocation deletes session authorization');
const duringCall=harness();await duringCall.guard.arm(60);duringCall.chrome.tabs.query=async()=>[{id:9}];eq((await duringCall.guard.authorize({modality:'OPI',requestId:'during-call'},duringCall.sender)).ok,false,'a call in another tab blocks new automatic answer');
const transientAuthorization=harness();await transientAuthorization.guard.arm(60);
transientAuthorization.chrome.runtime.lastError={message:'temporary idle API error'};
eq((await transientAuthorization.guard.authorize({modality:'OPI',requestId:'temporary-unavailable'},transientAuthorization.sender)).error,'presence-check-unavailable','temporary idle API error blocks the current call attempt');
eq(transientAuthorization.guard.snapshot().armed,true,'temporary idle API error does not disarm the operator session');
eq(transientAuthorization.sessionData.signalPresenceGuardSession.armed,true,'temporary idle API error preserves the explicit browser-session authorization');
transientAuthorization.chrome.runtime.lastError=null;
eq((await transientAuthorization.guard.authorize({modality:'OPI',requestId:'next-attempt-after-recovery'},transientAuthorization.sender)).ok,true,'the next eligible call can proceed after presence query recovers');

const periodicUnavailable=harness();await periodicUnavailable.guard.arm(60);
periodicUnavailable.chrome.runtime.lastError={message:'temporary polling error'};
periodicUnavailable.intervals[0]();
await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));
eq(periodicUnavailable.guard.snapshot().armed,true,'temporary periodic query failure preserves explicit authorization');
eq(periodicUnavailable.sessionData.signalPresenceGuardSession.armed,true,'periodic query failure keeps the session arm');

const pendingRestore=harness({},persisted.sessionData);
pendingRestore.chrome.runtime.lastError={message:'temporary restore query failure'};
await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));
eq(pendingRestore.guard.snapshot().armed,false,'unavailable restore does not authorize calls while status is uncertain');
eq(pendingRestore.guard.snapshot().reason,'presence-verification-pending','unavailable restore is distinguished from confirmed idle/lock');
eq(pendingRestore.sessionData.signalPresenceGuardSession.armed,true,'unavailable restore retains explicit same-session authorization for retry');
eq(pendingRestore.scheduledAlarms.has('signal-presence-restore-retry'),true,'unavailable restore schedules a bounded verification retry');
pendingRestore.chrome.runtime.lastError=null;
pendingRestore.alarms.emit({name:'signal-presence-restore-retry'});
await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));
eq(pendingRestore.guard.snapshot().armed,true,'a successful retry restores the same explicitly authorized browser session');
eq(pendingRestore.scheduledAlarms.has('signal-presence-restore-retry'),false,'successful restore clears the retry alarm');

const unknownState=harness();await unknownState.guard.arm(60);unknownState.setIdle('unknown');
eq((await unknownState.guard.authorize({modality:'OPI',requestId:'unknown-idle-state'},unknownState.sender)).error,'presence-check-unavailable','unknown idle state is treated as unverifiable, not as idle');
eq(unknownState.guard.snapshot().armed,true,'unknown idle state does not destroy the explicit session authorization');

const end=harness();await end.guard.arm(60);await end.message({type:'SIGNAL_PRESENCE_END',generation:end.guard.snapshot().generation,armIdentity:end.guard.snapshot().armIdentity},end.sender);eq(end.guard.snapshot().armed,false,'ending work session revokes');
// Current media is untouched: the module has no call/hangup/audio mutation surface.
assert(!/\.click\(|hangup|\.pause\(|\.stop\(|getUserMedia|tabCapture/.test(code));checks++;
console.log(JSON.stringify({suite:'presence-guard',environment:'Node VM / synthetic Chrome APIs',checks,result:'PASS',windowsAccepted:false}));
/* C05: diagnostic assertions in the mandatory existing presence suite. */
{
 const categories=[
  ['SENDER_ID_MISMATCH',s=>({...s,id:'wrong-runtime'})],
  ['SENDER_FRAME_INVALID',s=>({...s,frameId:1})],
  ['SENDER_TAB_INVALID',s=>({...s,tab:{...s.tab,id:-1}})],
  ['SENDER_URL_INVALID',s=>({...s,url:'https://example.invalid/profile'})],
  ['SENDER_TAB_URL_INVALID',s=>({...s,tab:{...s.tab,url:'https://example.invalid/profile'}})],
  ['SENDER_ORIGIN_INVALID',s=>({...s,origin:'https://example.invalid'})],
  ['SENDER_DOCUMENT_ID_INVALID',s=>({...s,documentId:undefined})],
  ['SENDER_DOCUMENT_INACTIVE',s=>({...s,documentLifecycle:'prerender'})],
  ['SENDER_PENDING_ROUTE_INVALID',s=>({...s,tab:{...s.tab,pendingUrl:'https://example.invalid'}})],
  ['SENDER_TAB_NOT_LIVE',s=>({...s,tab:{...s.tab,discarded:true}})]
 ];
 const create=async(prepared=false)=>{const h=harness({}, {}, 'extension/ui/popup.html',prepared);assert.equal((await h.guard.arm(60)).ok,true);return h;};
 const msg=(h,type='SIGNAL_PRESENCE_AUTHORIZE')=>({type,modality:'OPI',requestId:crypto.randomUUID(),attemptId:crypto.randomUUID(),generation:h.guard.snapshot().generation,armIdentity:h.guard.snapshot().armIdentity});
 const turn=()=>new Promise(r=>setImmediate(r));let checks=0;
 const check=(v,label)=>{assert.ok(v,label);checks++;};
 for(const [code,mutate] of categories){
  const h=await create(),m=msg(h),r=await h.message(m,mutate(h.sender)),d=r.authorizationDiagnostic?.senderDenial;
  check(!r.ok&&r.error==='sender-not-authorized','fail closed '+code);
  check(d?.code===code&&d.codes.length===1&&d.predicates[code]==='FAIL','exact '+code);
  check(d.evaluatedAtMs<=d.decisionAtMs&&d.evaluatedMonoMs<=d.decisionMonoMs&&d.evaluationMs>=0,'timing '+code);
  check(r.authorizationDiagnostic.attemptId===m.attemptId&&r.authorizationDiagnostic.requestId===m.requestId,'correlation '+code);
  await turn();await turn();
  check(h.data.signalAutoAnswerDiagnosticsV1.entries.at(-1).senderDenial.code===code,'journal '+code);
  check(!('effectifEvents' in h.data)&&!JSON.stringify(d).includes('example.invalid'),'independent private '+code);
 }
 const h=await create(),multi=await h.message(msg(h),{...h.sender,id:'bad',frameId:1,url:'https://example.invalid/profile',documentLifecycle:'cached'});
 check(['SENDER_ID_MISMATCH','SENDER_FRAME_INVALID','SENDER_URL_INVALID','SENDER_DOCUMENT_INACTIVE'].every(c=>multi.authorizationDiagnostic.senderDenial.codes.includes(c)),'multiple predicates');
 const noTab=await h.message(msg(h),{...h.sender,tab:undefined});
 check(noTab.authorizationDiagnostic.senderDenial.predicates.SENDER_TAB_URL_INVALID==='NOT_APPLICABLE','missing tab');
 const p=await create(true);
 p.chrome.scripting={executeScript:async()=>[{documentId:p.sender.documentId,frameId:0,result:false}]};
 const stale={...p.sender,url:p.sender.url+'/statistics'};
 const deny=await p.message(msg(p),stale);
 check(deny.error==='sender-not-authorized'&&deny.authorizationDiagnostic.senderDenial.code==='SENDER_DOCUMENT_PROOF_FAILED','document proof primary');
 check(deny.authorizationDiagnostic.senderDenial.codes.includes('SENDER_URL_INVALID'),'retain snapshot failure');
 p.chrome.scripting={executeScript:async()=>[{documentId:p.sender.documentId,frameId:0,result:true}]};
 const grant=await p.message(msg(p),stale);
 check(grant.ok&&grant.documentProof==='PINNED_RECOVERY','same document recovery preserved');
 const q=await create();let unblock,entered=false;const original=q.chrome.storage.local.set;
 q.chrome.storage.local.set=async patch=>{if(patch.signalAutoAnswerDiagnosticsV1){entered=true;await new Promise(r=>unblock=r);}return original(patch);};
 const block=await q.message(msg(q),{...q.sender,frameId:1});await turn();
 check(entered&&block.authorizationDiagnostic.senderDenial.code==='SENDER_FRAME_INVALID','journal blocked independently');
 try{const r=await Promise.race([q.message(msg(q),q.sender),new Promise((_,reject)=>setTimeout(()=>reject(Error('diagnostic write delayed grant')),250))]);check(r.ok,'authorization not blocked');}finally{if(unblock)unblock();await turn();}
 const v=await create(),vri=await v.message({...msg(v),modality:'VRI'},v.sender);
 check(vri.error==='modality-not-eligible'&&!vri.authorizationDiagnostic.senderDenial,'VRI unchanged');
 const end=await v.message(msg(v,'SIGNAL_PRESENCE_END'),{...v.sender,frameId:1});
 check(end.authorizationDiagnostic.senderDenial.gate==='PRESENCE_END_IDENTITY','presence stage');
 const rel=await v.message(msg(v,'SIGNAL_PRESENCE_RELEASE'),{...v.sender,frameId:1});
 check(rel.authorizationDiagnostic.senderDenial.gate==='RELEASE_CORE','release stage');
 const f=await create(),set=f.chrome.storage.local.set;let fail=true;
 f.chrome.storage.local.set=async patch=>{if(patch.signalAutoAnswerDiagnosticsV1&&fail){fail=false;throw Error('synthetic storage failure');}return set(patch);};
 await f.message(msg(f),{...f.sender,frameId:1});await turn();await turn();
 await f.message(msg(f),{...f.sender,frameId:1});await turn();await turn();
 check(f.data.signalAutoAnswerDiagnosticsV1.writeFailures>=1&&f.data.signalAutoAnswerDiagnosticsV1.dropped>=1,'storage loss explicit');
 check((await f.message(msg(f),f.sender)).ok,'grant after diagnostic failure');
 console.log('AC_C05_CI='+JSON.stringify({status:'PASS',checks,synthetic:true}));
}


/* SI66: replay the call-transition disarm mechanism using actual worker code. */
{
 const begin=async ({validate=true}={})=>{
   const h=harness();await h.guard.arm(60);
   const before=h.guard.snapshot();
   const m={type:'SIGNAL_PRESENCE_AUTHORIZE',modality:'OPI',requestId:crypto.randomUUID(),attemptId:crypto.randomUUID(),generation:before.generation,armIdentity:before.armIdentity};
   eq((await h.message(m,h.sender)).ok,true,'handoff grant');
   if(validate)eq((await h.message({...m,type:'SIGNAL_PRESENCE_VALIDATE'},h.sender)).ok,true,'handoff validate');
   const end={...m,type:'SIGNAL_PRESENCE_END',transitionRequestId:m.requestId,availability:'offline',priorAvailability:'online'};
   const sender={...h.sender,url:h.sender.url,tab:{id:7,url:callUrl}};
   h.chrome.tabs.get=async id=>({id,url:callUrl});
   h.chrome.scripting={executeScript:async opts=>[{frameId:0,documentId:h.sender.documentId,result:true}]};
   return {h,m,end,sender,before,release:{...m,type:'SIGNAL_PRESENCE_RELEASE',routeConfirmed:true}};
 };
 const x=await begin();
 eq((await x.h.message(x.end,x.h.sender)).reason,'call-handoff-pending','offline after validated Connect is provisional');
 eq(x.h.guard.snapshot().armed,false,'pending cannot appear ready');
 eq(x.h.sessionData.signalPresenceGuardSession,undefined,'pending arm is not restart-restorable');
 const restart=harness({},x.h.sessionData);
 eq((await restart.message({type:'SIGNAL_PRESENCE_STATUS'},restart.popupSender)).state.armed,false,'interrupted handoff restarts disarmed');
 eq((await x.h.message({...x.m,requestId:crypto.randomUUID()},x.h.sender)).error,'call-handoff-pending','pending denies every new lease');
 eq((await x.h.message(x.release,{...x.sender,documentId:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'})).ok,false,'other document cannot settle');
 eq((await x.h.message(x.release,x.sender)).reason,'call-handoff-confirmed','SPA stale sender URL requires native pinned call proof');
 eq(x.h.guard.snapshot().armed,true,'same explicit arm survives call transition');
 eq(x.h.guard.snapshot().generation,x.before.generation,'generation unchanged');
 eq(x.h.guard.snapshot().armIdentity,x.before.armIdentity,'no auto-rearm/new identity');
 eq(x.h.sessionData.signalPresenceGuardSession.armIdentity,x.before.armIdentity,'restore existing arm only after proof');
 x.h.chrome.tabs.get=async id=>({id,url:PROFILE});
 for(let i=0;i<7;i++){
  const s=x.h.guard.snapshot(),m={type:'SIGNAL_PRESENCE_AUTHORIZE',modality:'OPI',requestId:crypto.randomUUID(),attemptId:crypto.randomUUID(),generation:s.generation,armIdentity:s.armIdentity};
  eq((await x.h.message(m,x.h.sender)).ok,true,'subsequent eligible offer '+(i+1));
  eq((await x.h.message({...m,type:'SIGNAL_PRESENCE_VALIDATE'},x.h.sender)).ok,true,'subsequent validation '+(i+1));
  eq((await x.h.message({...m,type:'SIGNAL_PRESENCE_RELEASE'},x.h.sender)).released,true,'subsequent exact release '+(i+1));
 }
 eq((await x.h.message({...x.end,transitionRequestId:undefined},x.h.sender)).reason,'session-ended-confirm-again','ordinary offline still revokes');
 eq(x.h.guard.snapshot().armed,false,'ordinary offline disarms');
 for(const mode of ['unvalidated','missing-request','wrong-attempt','unknown-prior','wrong-route','wrong-proof-document','timeout-release','expired','lock','pause','storage-clear','storage-save']){
   const y=await begin({validate:mode!=='unvalidated'});
   if(mode==='storage-clear')y.h.chrome.storage.session.remove=async()=>{throw Error('fixture');};
   if(mode==='missing-request')delete y.end.transitionRequestId;
   if(mode==='wrong-attempt')y.end.attemptId=crypto.randomUUID();
   if(mode==='unknown-prior')y.end.priorAvailability='unknown';
   await y.h.message(y.end,y.h.sender);
   if(['wrong-route','wrong-proof-document','timeout-release','expired','lock','pause','storage-save'].includes(mode)){
     if(mode==='wrong-proof-document')y.h.chrome.scripting.executeScript=async()=>[{frameId:0,documentId:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',result:true}];
     if(mode==='expired')y.h.setNow(107001);
     if(mode==='lock')y.h.stateChanged.emit('locked');
     if(mode==='pause')await y.h.message({type:'SIGNAL_PRESENCE_PAUSE'},y.h.popupSender);
     if(mode==='storage-save')y.h.chrome.storage.session.set=async()=>{throw Error('fixture');};
     await y.h.message(mode==='timeout-release'?{...y.release,routeConfirmed:false}:y.release,mode==='wrong-route'?y.h.sender:y.sender);
   }
   eq(y.h.guard.snapshot().armed,false,'fail closed: '+mode);
   eq(y.h.guard.snapshot().handoffPending,false,'no pending grant: '+mode);
 }
 console.log('AC_SI66_HANDOFF PASS: 7 eligible offers, 12 fail-closed scenarios, same identity and restart safety');
}
