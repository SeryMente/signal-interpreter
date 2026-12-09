import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {webcrypto} from "node:crypto";

const source=fs.readFileSync("extension/platform-screenshot.js","utf8");
// Public production API, untouched source. Fail closed before any privileged I/O.
let privileged=0,cleared=[];
const forbidden=()=>{privileged++;throw Error("unexpected privileged operation");};
const deny={chrome:{tabs:{query:forbidden,get:forbidden,sendMessage:forbidden,captureVisibleTab:forbidden},storage:{local:{get:forbidden,set:forbidden}},alarms:{create:forbidden,clear:n=>cleared.push(n)}},fetch:forbidden,console};
deny.self=deny;
vm.runInNewContext(source,deny);
const publicApi=deny.SignalPlatformScreenshot;
publicApi.configure({record:forbidden,relay:{uploadScreenshot:forbidden}});
publicApi.start();
for(const result of [await publicApi.captureActive("manual"),await publicApi.request("alarm"),...await Promise.all([publicApi.request("manual"),publicApi.request("alarm")])]){
  assert.equal(result.ok,true);
  assert.equal(result.skipped,"screenshots-disabled-pending-privacy-review");
  assert.equal(result.results.length,0);
}
assert.equal(privileged,0);
assert.deepEqual(cleared,["signal-platform-screenshot"]);
assert.equal(Object.hasOwn(publicApi,"captureOne"),false);
console.log("SCREENSHOT_PUBLIC_PRIVACY_DENIAL=PASS");
// Historical private helper: exercise old hash/route/mask/dedup obligations with dummy
// bytes and mock-only VM APIs. Do not alter production source or restore its permission.
// The seam is installed only in this isolated in-memory test copy.
const state={signalPlatformScreenshotState:null};
const uploads=[];
let imageData="data:image/jpeg;base64,/9j/AA==";
const chrome={
  runtime:{getManifest:()=>({version:"test"})},
  storage:{local:{
    async get(){return{signalPlatformScreenshotState:state.signalPlatformScreenshotState};},
    async set(value){state.signalPlatformScreenshotState=value.signalPlatformScreenshotState;}
  }},
  tabs:{
    async query(){return[{id:7,windowId:3,active:true,url:"https://app.cloudinterpreter.com/call/abcdefghijklmnopqrstuvwxyz"}];},
    async get(){return{id:7,windowId:3,active:true,url:"https://app.cloudinterpreter.com/call/abcdefghijklmnopqrstuvwxyz"};},
    async sendMessage(tabId,message){eventsSent.push({tabId,message});return{ok:true};},
    async captureVisibleTab(){return imageData;}
  },
  alarms:{create(){}}
};
const relay={async uploadScreenshot(s){uploads.push(s);return{accepted:true,duplicate:false,remotePath:"observations/screenshots/2026-10-08/_call_ID_--"+s.sha256+".jpg"};}};
const recorded=[];
const eventsSent=[];
const sandbox={chrome,crypto:webcrypto,atob,console,Promise,Date,Math,Uint8Array,Set,Map,URL};
sandbox.window=sandbox;
const anchor="global.SignalPlatformScreenshot={configure:configure,start:start,captureActive:captureActive,request:request,";
assert.equal(source.split(anchor).length,2);
const historical=source.replace(anchor,anchor+"__fixtureCaptureOne:captureOne,");
vm.runInNewContext(historical,sandbox);
async function historicalCapture(reason){
  const tab=(await chrome.tabs.query())[0];
  const result=await sandbox.SignalPlatformScreenshot.__fixtureCaptureOne(tab,reason);
  return {ok:true,results:[result]};
}
sandbox.SignalPlatformScreenshot.configure({record:(a,p,l,c)=>recorded.push({a,p,l,c}),relay});
const first=await historicalCapture("unit-test");
assert.equal(first.ok,true);
assert.equal(first.results[0].changed,true);
assert.equal(uploads.length,1);
assert.equal(uploads[0].route,"/call/<ID>");
assert.equal(uploads[0].mimeType,"image/jpeg");
assert.equal(typeof uploads[0].base64,"string");
assert.equal("imageBase64" in uploads[0],false);
assert.match(uploads[0].sha256,/^[a-f0-9]{64}$/);
assert.equal(eventsSent[0].message.type,"EFFECTIF_SCREENSHOT_PREPARE");
assert.equal(eventsSent.at(-1).message.type,"EFFECTIF_SCREENSHOT_RESTORE");
const second=await historicalCapture("unit-test-duplicate");
assert.equal(second.results[0].changed,false);
assert.equal(uploads.length,1);
imageData="data:image/jpeg;base64,/9j/Ag==";
const third=await historicalCapture("unit-test-changed");
assert.equal(third.results[0].changed,true);
assert.equal(uploads.length,2);
assert.ok(recorded.some(x=>x.a==="PLATFORM_SCREENSHOT_CHANGED"));
assert.ok(recorded.some(x=>x.a==="PLATFORM_SCREENSHOT_UNCHANGED"));
console.log("SCREENSHOT_HISTORICAL_HELPER_MOCK_ONLY=PASS");
console.log("PLATFORM_SCREENSHOT_TEST=PASS");
