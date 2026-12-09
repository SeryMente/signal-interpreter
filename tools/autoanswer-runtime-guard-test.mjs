import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const source = fs.readFileSync("extension/content.js", "utf8");
const markerStart = source.indexOf("  var RUNTIME_VERSION =");
const markerEnd = source.indexOf("  try { delete window.__SIGNAL_INTERPRETER_CLOUD_V0913__; }");
assert(markerStart >= 0 && markerEnd > markerStart, "runtime marker bootstrap boundaries");
const bootstrap = source.slice(markerStart, markerEnd);

function boot(version, existing) {
  let disposed = [];
  const window = { __SIGNAL_INTERPRETER_CLOUD_RUNTIME__: existing || null };
  const context = {
    window,
    chrome: { runtime: { id: "extension-id", getManifest: () => ({ version }) } },
    document: {
      querySelectorAll: () => [],
      getElementById: () => null
    },
    deactivateForHotload: reason => disposed.push(reason),
    Date
  };
  vm.runInNewContext("(function(){\n" + bootstrap + "\n}).call(this);", context);
  return { marker: window.__SIGNAL_INTERPRETER_CLOUD_RUNTIME__, disposed };
}

let disposed = 0;
const current = {
  extensionId: "extension-id",
  version: "0.10.39",
  active: true,
  dispose: () => { disposed++; }
};
const duplicate = boot("0.10.39", current);
assert.equal(disposed, 0, "same extension and version never disposes the live runtime");
assert.equal(duplicate.marker, current, "same-version injection keeps the existing runtime");
assert.equal(current.duplicateInjectionCount, 1, "duplicate injection is counted without starting another runtime");
assert.ok(current.lastDuplicateInjectionAt, "duplicate injection timestamp is retained");

let upgradeReason = null;
const oldRuntime = {
  extensionId: "extension-id",
  version: "0.10.39",
  active: true,
  dispose: reason => { upgradeReason = reason; }
};
const upgraded = boot("0.10.47", oldRuntime);
assert.equal(upgradeReason, "runtime-upgrade-replaced", "version upgrade disposes the previous runtime");
assert.equal(upgraded.marker.version, "0.10.47", "version upgrade starts the new runtime");

let replacedReason = null;
const otherExtension = {
  extensionId: "another-extension",
  version: "0.10.39",
  active: true,
  dispose: reason => { replacedReason = reason; }
};
boot("0.10.39", otherExtension);
assert.equal(replacedReason, "runtime-upgrade-replaced", "different extension identity is not suppressed");

const presenceStart = source.indexOf("  var presenceState = { armed: false };");
const presenceEnd = source.indexOf("  var route = location.pathname;", presenceStart);
assert(presenceStart >= 0 && presenceEnd > presenceStart, "presence hydration boundaries");
const presenceBootstrap = source.slice(presenceStart, presenceEnd);
async function presenceHarness(readPromise) {
  let stateListener = null;
  let answerChecks = 0;
  const context = {
    chrome: {
      storage: {
        local: { get: () => readPromise },
        onChanged: { addListener: listener => { stateListener = listener; } }
      }
    },
    runtimeMarker: { active: true },
    autoAnswer: () => { answerChecks++; }
  };
  vm.runInNewContext("(function(){\n" + presenceBootstrap + "\nthis.readPresence = () => presenceState;\n}).call(this);", context);
  return {
    context,
    changed: (changes, area = "local") => stateListener(changes, area),
    answerChecks: () => answerChecks
  };
}

let resolveStored;
const storedPromise = new Promise(resolve => { resolveStored = resolve; });
const presence = await presenceHarness(storedPromise);
resolveStored({ signalPresenceGuard: { armed: true, generation: 4, reason: "explicit-availability" } });
await Promise.resolve();
await Promise.resolve();
assert.equal(presence.context.readPresence().armed, true, "stored presence state hydrates before use");
assert.equal(presence.answerChecks(), 1, "hydration wakes the incoming-call detector");
presence.changed({ signalPresenceGuard: { newValue: { armed: false, generation: 5, reason: "manual-pause" } } });
assert.equal(presence.context.readPresence().armed, false, "presence revocation is immediately reflected");
assert.equal(presence.answerChecks(), 2, "presence changes re-run eligibility checks");

let lateResolve;const late=await presenceHarness(new Promise(r=>lateResolve=r));
late.changed({signalPresenceGuard:{newValue:{armed:false,generation:7,reason:"manual-pause"}}});
lateResolve({signalPresenceGuard:{armed:true,generation:6,reason:"old-arm"}});await Promise.resolve();await Promise.resolve();
assert.equal(late.context.readPresence().armed,false,"late hydration cannot resurrect revoked arm");
const failed = await presenceHarness(Promise.reject(new Error("storage unavailable")));
await new Promise(resolve => setImmediate(resolve));
assert.equal(failed.context.readPresence().armed, false, "storage failure remains fail-closed");
assert.equal(failed.answerChecks(), 0, "failed hydration never arms or runs answer flow");

console.log(JSON.stringify({
  suite: "autoanswer-runtime-guard",
  checks: 15,
  result: "PASS",
  environment: "Node VM / synthetic Chrome APIs"
}));

const bg=fs.readFileSync("extension/background.js","utf8");
const prepStart=bg.indexOf("  var autoAnswerPreparationFlights =");
const prepEnd=bg.indexOf("  async function recoverAfterRuntimeBoundary(",prepStart);
assert(prepStart>=0&&prepEnd>prepStart);
const origin="https://app.cloudinterpreter.com", profilePath="/profile/cmu2wuz1v0uwr07adbzb9djfz", profile=origin+profilePath;
function prepareHarness(options={}){
  let injections=0,probes=0,confirmations=0,reads=0,release;
  const tab={id:7,url:profile,status:"complete"};
  const ctx={URL,Date,Map,Promise,AUTHORIZED_ORIGIN:origin,AUTHORIZED_PROFILE_PATH:profilePath,
    cachedConfig:{autoAnswerEnabled:true},crypto:{randomUUID:()=>"nonce"},
    isAuthorizedProfileUrl:s=>s===profile||s===profile+"/",
    hotloadSnapshotBlocked:s=>!s||s.blocked===true,
    readHotloadSafetySnapshot:async()=>({blocked:options.active===true||(options.race===true&&reads>0)}),
    chrome:{runtime:{id:"extension-id",getManifest:()=>({version:"0.10.62"})},
      storage:{local:{get:async()=>({effectifConfig:{autoAnswerEnabled:true},signalLabLock:options.lab===true})}},
      tabs:{query:async()=>{reads++;return options.pendingCall?[tab,{id:8,pendingUrl:origin+"/call/test"}]:[tab]}}},
    record(){},
    runExtensionScript:async spec=>{
      if(spec.files){injections++;assert.deepEqual(Array.from(spec.target.documentIds),["doc-a"]);return [];}
      if(spec.target.documentIds){confirmations++;return [{frameId:0,documentId:"doc-a",result:{status:"present",observerActive:true,ready:true}}];}
      probes++;if(options.hold)await new Promise(r=>release=r);
      if(options.error)throw Error("probe unavailable");
      if(options.present)return [{frameId:0,documentId:"doc-a",result:{status:"present",observerActive:!options.unhealthy,ready:!options.unhealthy}}];
      return [{frameId:0,documentId:options.noDocument?null:"doc-a",result:{status:"missing",nonce:"nonce"}}];
    }
  };
  vm.createContext(ctx);vm.runInContext(bg.slice(prepStart,prepEnd),ctx);
  return {ctx,counts:()=>({injections,probes,confirmations}),release:()=>release()};
}
let warm=prepareHarness();let wr=await warm.ctx.prepareAutoAnswerRuntimeForTab(7,"startup");
assert.equal(wr.ready,true);assert.deepEqual(warm.counts(),{injections:1,probes:1,confirmations:1});
let present=prepareHarness({present:true});assert.equal((await present.ctx.prepareAutoAnswerRuntimeForTab(7,"watchdog")).ready,true);assert.equal(present.counts().injections,0);
let unhealthy=prepareHarness({present:true,unhealthy:true});assert.equal((await unhealthy.ctx.prepareAutoAnswerRuntimeForTab(7,"watchdog")).ready,false);assert.equal(unhealthy.counts().injections,0);
for(const opts of [{active:true},{pendingCall:true},{lab:true},{race:true},{noDocument:true},{error:true}]){
  const x=prepareHarness(opts);await x.ctx.prepareAutoAnswerRuntimeForTab(7,"adverse");assert.equal(x.counts().injections,0,JSON.stringify(opts));
}
let concurrent=prepareHarness({hold:true});const f1=concurrent.ctx.prepareAutoAnswerRuntimeForTab(7,"arm"),f2=concurrent.ctx.prepareAutoAnswerRuntimeForTab(7,"watchdog");assert.equal(f1,f2);
await new Promise(r=>setImmediate(r));concurrent.release();await f1;assert.equal(concurrent.counts().injections,1);
const probeCtx=vm.createContext({URL,Date,window:{},location:{href:profile}});
vm.runInContext("this.probe="+warm.ctx.probePreparedProfile.toString(),probeCtx);
assert.equal(probeCtx.probe(origin,profilePath,"extension-id","0.10.62","nonce").status,"missing");
assert.equal(probeCtx.window.__SIGNAL_INTERPRETER_PROFILE_PREWARM__.nonce,"nonce");
probeCtx.location.href=origin+"/call/race";
assert.equal(probeCtx.probe(origin,profilePath,"extension-id","0.10.62","nonce").status,"route-invalid");
const token={origin,profilePath,extensionId:"extension-id",version:"0.10.62",nonce:"nonce",expiresAt:Date.now()+5000};
function guardedBoot(url,permit){
 const w={__SIGNAL_INTERPRETER_PROFILE_PREWARM__:permit};let touched=0;
 const ctx={URL,Date,location:{href:url},window:w,chrome:{runtime:{id:"extension-id",getManifest:()=>({version:"0.10.62"})}},
   document:{querySelectorAll:()=>{touched++;return []},getElementById:()=>null},deactivateForHotload(){}};
 vm.runInNewContext("(function(){\n"+bootstrap+"\n}).call(this);",ctx);
 return {w,touched};
}
assert.equal(guardedBoot(profile,token).w.__SIGNAL_INTERPRETER_CLOUD_RUNTIME__.active,true);
assert.equal(guardedBoot(origin+"/call/race",token).touched,0);
assert.equal(guardedBoot(profile,{...token,expiresAt:Date.now()-1}).touched,0);
assert.equal(guardedBoot(profile,{...token,extensionId:"foreign"}).touched,0);
console.log(JSON.stringify({suite:"autoanswer-proactive-preparation",checks:15,result:"PASS",synthetic:true,scope:"profile runtime only; not platform acceptance"}));
